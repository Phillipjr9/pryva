import { SkeletonBlock, SkeletonHeading, SkeletonPage } from "@/components/dashboard/Skeleton";

export default function SettingsLoading() {
  return (
    <SkeletonPage>
      <SkeletonHeading />

      <div className="space-y-6" aria-hidden="true">
        <div className="rounded-2xl border border-line bg-white p-6 space-y-4">
          <SkeletonBlock className="h-6 w-32 rounded-lg" />
          <SkeletonBlock className="h-10 w-full rounded-xl" />
          <SkeletonBlock className="h-10 w-full rounded-xl" />
        </div>
        <div className="rounded-2xl border border-line bg-white p-6 space-y-4">
          <SkeletonBlock className="h-6 w-44 rounded-lg" />
          <SkeletonBlock className="h-14 w-full rounded-xl" />
        </div>
      </div>
    </SkeletonPage>
  );
}
