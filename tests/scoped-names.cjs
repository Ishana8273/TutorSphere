const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../server');
const id = n => n.toString(16).padStart(24, '0');
const org = id(1), outsideOrg = id(2), tutor = id(3), tutorUser = id(4);
const batch = id(5), learner = id(6), learnerUser = id(7), outside = id(8), outsideUser = id(9);
const missing = id(10), sessionId = id(11), assignment = id(12), submission = id(13), exam = id(14), paper = id(15);
const tx = {};
let queries = [], tables, modules;
function reset() {
    queries = [];
    modules = new Map();
    tables = {
        Membership: [
            {_id: tutor, organizationId: org, userId: tutorUser, roles: ['tutor'], status: 'active'},
            {_id: learner, organizationId: org, userId: learnerUser, roles: ['student'], status: 'suspended'},
            {_id: outside, organizationId: outsideOrg, userId: outsideUser, roles: ['student'], status: 'active'},
        ],
        User: [
            {_id: tutorUser, roles: ['tutor'], accountStatus: 'active'},
            {_id: learnerUser, firstName: 'Aarav', lastName: 'Sharma', email: 'private@example.invalid', password: 'private'},
            {_id: outsideUser, firstName: 'Other', lastName: 'Tenant'},
        ],
        Batch: [{_id: batch, organizationId: org, status: 'active', tutorMembershipId: tutor}],
        ClassSession: [{_id: sessionId, organizationId: org, batchId: batch, roster: [{studentMembershipId: learner, status: 'present'}, {studentMembershipId: outside, status: 'absent'}, {studentMembershipId: missing, status: 'unmarked'}]}],
        Assignment: [{_id: assignment, organizationId: org, batchId: batch, status: 'published', studentMembershipIds: [learner, outside], title: 'Test', maxMarks: 100}],
        Submission: [{_id: submission, organizationId: org, batchId: batch, assignmentId: assignment, studentMembershipId: learner, status: 'submitted', answer: 'Sample answer'}],
        Examination: [{_id: exam, organizationId: org, batchId: batch, status: 'scheduled', studentMembershipIds: [learner, outside, missing], papers: [{_id: paper, subject: 'Math', maxMarks: 100}]}],
        ExamPaperResult: [],
    };
}
function matches(row, filter) {
    return Object.entries(filter).every(([key, v]) => {
        const actual = row[key];
        if (v && typeof v === 'object' && '$in' in v) return v.$in.includes(actual);
        if (Array.isArray(actual)) return actual.includes(v);
        return actual === v;
    });
}
function model(name) {
    return Object.fromEntries(['find', 'findOne'].map(method => [method, filter => {
        const record = { name, method, filter, fields: '', session: null };
        queries.push(record);
        let rows = (tables[name] || []).filter(row => matches(row, filter));
        const q = {
            select(fields) { record.fields = fields; return q; },
            session(session) { record.session = session; return q; },
            sort() { return q; }, skip(n) { rows = rows.slice(n); return q; }, limit(n) { rows = rows.slice(0, n); return q; },
            lean() { return q; },
            then(resolve, reject) {
                const selected = rows.map(row => {
                    if (!record.fields) return row;
                    const fields = ['_id', ...record.fields.split(' ')];
                    return Object.fromEntries(Object.entries(row).filter(([k]) => fields.includes(k)));
                });
                return Promise.resolve(method === 'findOne' ? selected[0] || null : selected).then(resolve, reject);
            },
        };
        return q;
    }]));
}
function load(file) {
    if (modules.has(file)) return modules.get(file).exports;
    const mod = { exports: {} }; modules.set(file, mod);
    function req(name) {
        if (name === 'mongoose') return { isObjectIdOrHexString: v => typeof v === 'string' && /^[0-9a-f]{24}$/i.test(v), connection: { transaction: fn => fn(tx) } };
        if (name.startsWith('../models/')) return model(name.split('/').pop());
        if (name.endsWith('/learnerNames')) return load('utils/learnerNames.js');
        if (name.endsWith('/academicConflict')) return { guardAcademicWrite() { throw new Error('Unexpected write'); } };
        if (name.includes('/validators/')) return {};
        throw new Error(`Unexpected import ${name}`);
    }
    const code = fs.readFileSync(path.join(root, file), 'utf8');
    vm.runInThisContext(`(function(require,module,exports){${code}\n})`, {filename:file})(req, mod, mod.exports);
    return mod.exports;
}
const request = () => ({tenant:{organizationId:org,membership:{_id:tutor,roles:['tutor']}},user:{_id:tutorUser,roles:['tutor']},params:{batchId:batch,sessionId,assignmentId:assignment,submissionId:submission,examinationId:exam,paperId:paper},query:{}});
async function call(file, fn, req = request()) {
    const res = { headers:{}, code:0, body:null, set(k,v){this.headers[k]=v;return this;},status(v){this.code=v;return this;},json(v){this.body=v;return this;} };
    await load(`controllers/${file}.js`)[fn](req,res);
    return res;
}
const endpoints = [['classSessionController','getClassSessionDetails'],['gradeController','getSubmissions'],['gradeController','getSubmissionDetails'],['examMarksController','getExamPaperMarks']];
function lookupCalls() { return queries.filter(q => q.name === 'Membership' && q.method === 'find'); }
(async () => {
    let passed=0;
    async function test(name, fn){reset();await fn();passed++;console.log('PASS',name);}
    for (const [file, fn] of endpoints) {
        await test(`${fn}: assigned tutor gets name, no new private fields`, async () => {
            const res=await call(file,fn);assert.equal(res.code,200);
            const body=JSON.stringify(res.body);assert.ok(body.includes('Aarav Sharma'));assert.ok(!body.includes('Other Tenant'));assert.ok(!body.includes('private@example.invalid'));assert.ok(!body.includes('password'));assert.equal(res.headers['Cache-Control'],'no-store');
            assert.equal(lookupCalls().length,1);assert.equal(lookupCalls()[0].filter.organizationId,org);assert.equal(lookupCalls()[0].session,tx);
            assert.equal(lookupCalls()[0].filter.roles,'student');
            assert.ok(queries.filter(q=>q.name==='User'&&q.method==='find').every(q=>q.fields==='_id firstName lastName'&&q.session===tx));
        });
        await test(`${fn}: reassigned tutor denied before learner lookup`, async()=>{tables.Batch[0].tutorMembershipId=id(99);const r=await call(file,fn);assert.equal(r.code,403);assert.equal(lookupCalls().length,0);});
        await test(`${fn}: suspended tutor denied before learner lookup`, async()=>{tables.Membership[0].status='suspended';const r=await call(file,fn);assert.equal(r.code,403);assert.equal(lookupCalls().length,0);});
        await test(`${fn}: other organization denied before learner lookup`, async()=>{tables.Batch[0].organizationId=outsideOrg;const r=await call(file,fn);assert.equal(r.code,404);assert.equal(lookupCalls().length,0);});
        await test(`${fn}: archived batch admin read still works`, async()=>{tables.Membership[0].roles=['admin'];tables.Batch[0].status='archived';const r=await call(file,fn);assert.equal(r.code,200);assert.ok(JSON.stringify(r.body).includes('Aarav Sharma'));});
    }
    await test('Missing and cross-tenant learner rows retained without names',async()=>{const r=await call('classSessionController','getClassSessionDetails');const rows=r.body.data.classSession.roster;assert.deepEqual(rows.map(x=>x.studentName),['Aarav Sharma','','']);assert.deepEqual(rows.map(x=>x.studentMembershipId),[learner,outside,missing]);});
    await test('Empty helper input makes no DB query',async()=>{const out=await load('utils/learnerNames.js').withLearnerNames([],org,tx);assert.deepEqual(out,[]);assert.equal(queries.length,0);});
    await test('Lookup without transaction fails closed',async()=>{await assert.rejects(load('utils/learnerNames.js').withLearnerNames([{studentMembershipId:learner}],org));assert.equal(queries.length,0);});
    await test('Submission lookups limited to returned page, not extra pagination row',async()=>{tables.Submission=Array.from({length:51},(_,i)=>({_id:id(100+i),organizationId:org,batchId:batch,assignmentId:assignment,studentMembershipId:i===50?outside:learner,status:'submitted'}));const r=await call('gradeController','getSubmissions');assert.equal(r.body.data.submissions.length,50);assert.equal(r.body.data.hasMore,true);assert.deepEqual(lookupCalls()[0].filter._id.$in,[learner]);});
    console.log(`${passed} mocked assertions passed.`);
})().catch(e=>{console.error(e);process.exitCode=1;});
