export default function ResumeEditorLoading() {
  return (
    <div className="space-y-4 py-2" role="status" aria-label="Loading resume editor">
      <div className="flex items-center justify-between border-b border-rule pb-3">
        <div className="flex items-center gap-3">
          <div className="ar-skeleton h-4 w-20" />
          <div className="ar-skeleton h-5 w-52 max-w-full" />
        </div>
        <div className="flex items-center gap-2">
          <div className="ar-skeleton h-8 w-20" />
          <div className="ar-skeleton h-8 w-24" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
        <div className="panel p-5 space-y-4 md:col-span-5">
          <div className="ar-skeleton h-5 w-36" />
          <div className="ar-skeleton h-10 w-full" />
          <div className="ar-skeleton h-28 w-full" />
          <div className="ar-skeleton h-24 w-full" />
        </div>
        <div className="panel p-6 space-y-4 md:col-span-7">
          <div className="ar-skeleton h-7 w-1/2 mx-auto" />
          <div className="ar-skeleton h-4 w-2/3 mx-auto" />
          <div className="space-y-2.5 pt-4 border-t border-rule">
            <div className="ar-skeleton h-4 w-full" />
            <div className="ar-skeleton h-4 w-11/12" />
            <div className="ar-skeleton h-4 w-4/5" />
          </div>
        </div>
      </div>
    </div>
  );
}
