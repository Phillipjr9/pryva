import { SkeletonBlock, SkeletonHeading, SkeletonPage } from "@/components/dashboard/Skeleton";

export default function ServicesLoading() {
  return (
    <SkeletonPage>
      <SkeletonHeading />

      {/* Category Pills Skeleton */}
      <div className="flex gap-2 overflow-x-auto pb-1" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <SkeletonBlock key={index} className="h-9 w-28 shrink-0 rounded-full" />
        ))}
      </div>

      {/* Search and filters bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white p-4" aria-hidden="true">
        <SkeletonBlock className="h-10 flex-1 min-w-[200px] rounded-xl" />
        <SkeletonBlock className="h-10 w-36 rounded-xl" />
      </div>

      {/* Services Grid Skeleton */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div key={index} className="flex flex-col justify-between rounded-2xl border border-line bg-white p-5 space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <SkeletonBlock className="h-10 w-10 rounded-xl" />
                <SkeletonBlock className="h-5 w-16 rounded-full" />
              </div>
              <SkeletonBlock className="h-5 w-3/4 rounded-lg" />
              <SkeletonBlock className="h-3.5 w-full rounded-md" />
              <SkeletonBlock className="h-3.5 w-2/3 rounded-md" />
            </div>
            <div className="border-t border-line/60 pt-3.5 flex items-center justify-between">
              <SkeletonBlock className="h-6 w-20 rounded-md" />
              <SkeletonBlock className="h-9 w-24 rounded-xl" />
            </div>
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
