const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const FeeStructure = require("./models/FeeStructure");
const { createFeeStructureSchema: create, updateFeeStructureSchema: edit,
    changeFeeStructureStatusSchema: status } = require("./validators/feeStructureValidator");

const base = { name: "Monthly Tuition", code: " fee-dec ", frequency: "monthly", components: [
    { name: " Tuition ", amountPaise: 200000 }, { name: "Materials", amountPaise: 50000 },
] };
let passed = 0;
function check(name, test) { test(); passed++; console.log("PASS", name); }
const invalid = (name, fields) => check(name, () => assert.equal(create.safeParse({ ...base, ...fields }).success, false));
check("normalize code and component name, integer total", () => {
    const v = create.parse(base); assert.equal(v.code, "FEE-DEC"); assert.equal(v.components[0].name, "Tuition");
    assert.equal(v.components.reduce((s,c) => s+c.amountPaise,0), 250000);
});
invalid("fractional paise", { components: [{name:"Tuition", amountPaise: 1.5}] });
invalid("numeric string", { components: [{name:"Tuition", amountPaise: "200000"}] });
invalid("zero", { components: [{name:"Tuition", amountPaise: 0}] });
invalid("negative", { components: [{name:"Tuition", amountPaise: -1}] });
invalid("component cap", { components: [{name:"Tuition", amountPaise: 10000001}] });
invalid("duplicate normalized names", { components: [{name:"Tuition", amountPaise: 1}, {name:" tuition ", amountPaise: 2}] });
invalid("total cap", { components: Array.from({length:11},(_,i)=>({name:`Item ${i}`,amountPaise:10000000})) });
invalid("empty components", {components:[]});
invalid("more than 20 components", {components:Array.from({length:21},(_,i)=>({name:`Item ${i}`,amountPaise:1}))});
invalid("currency injection", {currency:"USD"});
invalid("status injection", {status:"active"});
invalid("total injection", {totalAmountPaise: 1});
invalid("tenant injection", {organizationId: "abc"});
invalid("unsupported frequency", {frequency:"weekly"});
invalid("invalid code", {code:"A B"});
check("partial draft update",()=>assert.equal(edit.safeParse({name:"New name"}).success,true));
check("empty update rejected",()=>assert.equal(edit.safeParse({}).success,false));
check("status schema accepts active and archived",()=>{assert.equal(status.safeParse({status:"active"}).success,true);assert.equal(status.safeParse({status:"archived"}).success,true);});
check("status schema rejects draft and metadata injection",()=>{assert.equal(status.safeParse({status:"draft"}).success,false);assert.equal(status.safeParse({status:"active",activatedBy:"x"}).success,false);});
(async()=>{
    const ids={organizationId:new mongoose.Types.ObjectId(),batchId:new mongoose.Types.ObjectId(),createdBy:new mongoose.Types.ObjectId()};
    const doc=new FeeStructure({...create.parse(base),...ids});
    await doc.validate(); assert.equal(doc.currency,"INR"); assert.equal(doc.status,"draft"); passed++; console.log("PASS model valid defaults");
    for (const [label,components] of [["model rejects fractional paise",[{name:"Tuition",amountPaise:1.5}]], ["model rejects duplicate names",[{name:"Tuition",amountPaise:1},{name:"tuition",amountPaise:2}]], ["model rejects excessive total",Array.from({length:11},(_,i)=>({name:`Item ${i}`,amountPaise:10000000}))]]) {
        await assert.rejects(new FeeStructure({...create.parse(base),...ids,components}).validate()); passed++; console.log("PASS",label);
    }
    check("model declares tenant code unique index",()=>assert(FeeStructure.schema.indexes().some(([key,opts])=>key.organizationId===1&&key.code===1&&opts.unique===true)));
    console.log(`${passed} offline tests passed.`);
})().catch(e=>{console.error(e); process.exitCode=1;});
