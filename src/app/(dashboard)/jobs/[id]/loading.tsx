export default function JobDetailLoading() {
  return (
    <div className="space-y-5 py-2" role="status" aria-label="Loading job analysis">
      <div className="flex flex-col gap-3 border-b border-rule pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <div className="ar-skeleton h-3 w-28" />
          <div className="ar-skeleton h-7 w-64 max-w-full" />
          <div className="ar-skeleton h-4 w-44" />
        </div>
        <div className="ar-skeleton h-10 w-44" />
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="panel p-5 space-y-3 lg:col-span-7">
          <div className="ar-skeleton h-5 w-40" />
          <div className="ar-skeleton h-4 w-full" />
          <div className="ar-skeleton h-4 w-11/12" />
          <div className="ar-skeleton h-28 w-full" />
        </div>
        <div className="panel p-5 space-y-3 lg:col-span-5">
          <div className="ar-skeleton h-5 w-36" />
          <div className="ar-skeleton h-20 w-full" />
          <div className="ar-skeleton h-10 w-full" />
        </div>
      </div>
    </div>
  );
}
