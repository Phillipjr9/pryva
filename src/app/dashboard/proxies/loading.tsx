import { SkeletonBlock, SkeletonHeading, SkeletonPage } from "@/components/dashboard/Skeleton";

export default function ProxiesLoading() {
  return (
    <SkeletonPage>
      <SkeletonHeading />

      {/* Plan selection card skeleton */}
      <div className="rounded-2xl border border-line bg-white p-5 sm:p-7 space-y-6" aria-hidden="true">
        <SkeletonBlock className="h-6 w-48 rounded-lg" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SkeletonBlock className="h-14 rounded-xl" />
          <SkeletonBlock className="h-14 rounded-xl" />
          <SkeletonBlock className="h-14 rounded-xl" />
          <SkeletonBlock className="h-14 rounded-xl" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-cream p-4">
          <SkeletonBlock className="h-8 w-28 rounded-lg" />
          <SkeletonBlock className="h-11 w-32 rounded-xl" />
        </div>
      </div>

      {/* Slots section skeleton */}
      <div className="space-y-3" aria-hidden="true">
        <SkeletonBlock className="h-6 w-36 rounded-lg" />
        <div className="rounded-2xl border border-line bg-white p-5 space-y-3">
          <SkeletonBlock className="h-5 w-40 rounded-md" />
          <SkeletonBlock className="h-4 w-60 rounded-md" />
        </div>
      </div>
    </SkeletonPage>
  );
}
