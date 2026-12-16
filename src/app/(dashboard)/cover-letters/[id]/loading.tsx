export default function CoverLetterDetailLoading() {
  return (
    <div className="space-y-5 py-2" role="status" aria-label="Loading cover letter">
      <div className="flex items-center justify-between border-b border-rule pb-4">
        <div className="space-y-2">
          <div className="ar-skeleton h-3.5 w-24" />
          <div className="ar-skeleton h-7 w-64 max-w-full" />
        </div>
        <div className="flex gap-2">
          <div className="ar-skeleton h-9 w-24" />
          <div className="ar-skeleton h-9 w-24" />
        </div>
      </div>
      <div className="panel p-6 space-y-3">
        <div className="ar-skeleton h-4 w-32" />
        <div className="ar-skeleton h-4 w-full" />
        <div className="ar-skeleton h-4 w-11/12" />
        <div className="ar-skeleton h-4 w-full" />
        <div className="ar-skeleton h-4 w-4/5" />
      </div>
    </div>
  );
}
