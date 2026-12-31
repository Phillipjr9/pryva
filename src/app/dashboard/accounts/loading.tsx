import { SkeletonBlock, SkeletonHeading, SkeletonPage } from "@/components/dashboard/Skeleton";

export default function AccountsLoading() {
  return (
    <SkeletonPage>
      <SkeletonHeading />

      {/* Category filters */}
      <div className="flex gap-2 overflow-x-auto pb-1" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((index) => (
          <SkeletonBlock key={index} className="h-9 w-24 shrink-0 rounded-full" />
        ))}
      </div>

      {/* Search Bar */}
      <div className="rounded-2xl border border-line bg-white p-4" aria-hidden="true">
        <SkeletonBlock className="h-10 w-full rounded-xl" />
      </div>

      {/* Listings Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div key={index} className="rounded-2xl border border-line bg-white p-5 space-y-4">
            <div className="flex items-center gap-3">
              <SkeletonBlock className="size-11 rounded-xl" />
              <div className="flex-1 space-y-1.5">
                <SkeletonBlock className="h-4.5 w-3/4 rounded-md" />
                <SkeletonBlock className="h-3.5 w-1/2 rounded-md" />
              </div>
            </div>
            <div className="border-t border-line/60 pt-3 flex items-center justify-between">
              <SkeletonBlock className="h-6 w-20 rounded-md" />
              <SkeletonBlock className="h-9 w-24 rounded-xl" />
            </div>
          </div>
        ))}
      </div>
    </SkeletonPage>
  );
}
