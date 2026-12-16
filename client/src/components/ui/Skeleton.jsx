import './ui.css';

export function Skeleton({
    width = '100%',
    height = '16px',
    variant = 'rectangle',
    className = ''
}) {
    return (
        <div
            className={`ts-skeleton ts-skeleton-${variant} ${className}`}
            style={{ width, height }}
            aria-hidden="true"
        />
    );
}

export function TableSkeleton({ rows = 4, columns = 3 }) {
    return (
        <section
            className="card ts-list-skeleton"
            role="status"
            aria-label="Loading records"
            aria-busy="true"
        >
            <Skeleton width="36%" height="18px" />
            {Array.from({ length: rows }, (_, rowIndex) => (
                <div
                    className="ts-skeleton-table-row"
                    key={rowIndex}
                    style={{
                        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`
                    }}
                >
                    {Array.from({ length: columns }, (_, columnIndex) => (
                        <Skeleton
                            key={columnIndex}
                            width={columnIndex === 0 ? '90%' : '70%'}
                            height="12px"
                        />
                    ))}
                </div>
            ))}
        </section>
    );
}

export function DashboardSkeleton() {
    return (
        <section className="dashboard-skeleton" role="status" aria-label="Loading academic information" aria-busy="true">
            <span>Loading academic information…</span>
            <div className="metrics" aria-hidden="true">
                {[0, 1, 2, 3].map(index => (
                    <div className="card skeleton-card" key={index}>
                        <div className="skeleton-line short" />
                        <div className="skeleton-line number" />
                        <div className="skeleton-line" />
                    </div>
                ))}
            </div>
            <div className="desk-grid" aria-hidden="true">
                {[0, 1].map(index => (
                    <div className="card skeleton-card skeleton-panel" key={index}>
                        <div className="skeleton-line short" />
                        <div className="skeleton-line" />
                        <div className="skeleton-line" />
                        <div className="skeleton-line short" />
                    </div>
                ))}
            </div>
        </section>
    );
}

