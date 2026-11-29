import { DashboardPageSkeleton } from "@/components/ui/LoadingSkeletons";

export default function RootLoading() {
  return (
    <div className="min-h-screen bg-cream px-6 py-8 md:px-10">
      <div className="mx-auto max-w-6xl">
        <DashboardPageSkeleton />
      </div>
    </div>
  );
}
