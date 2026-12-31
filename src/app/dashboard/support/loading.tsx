import { SkeletonBlock, SkeletonHeading, SkeletonPage } from "@/components/dashboard/Skeleton";

export default function SupportLoading() {
  return (
    <SkeletonPage>
      <SkeletonHeading />

      <div className="grid gap-6 md:grid-cols-2" aria-hidden="true">
        <div className="rounded-2xl border border-line bg-white p-6 space-y-4">
          <SkeletonBlock className="h-6 w-40 rounded-lg" />
          <SkeletonBlock className="h-14 w-full rounded-xl" />
          <SkeletonBlock className="h-14 w-full rounded-xl" />
          <SkeletonBlock className="h-14 w-full rounded-xl" />
        </div>
        <div className="rounded-2xl border border-line bg-white p-6 space-y-4">
          <SkeletonBlock className="h-6 w-36 rounded-lg" />
          <SkeletonBlock className="h-40 w-full rounded-xl" />
          <SkeletonBlock className="h-10 w-full rounded-xl" />
        </div>
      </div>
    </SkeletonPage>
  );
}
