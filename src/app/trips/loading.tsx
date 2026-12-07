import { Card } from "@/components/ui/card";

export default function TripsLoading() {
  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl space-y-6 px-4 py-8">
      {/* Boarding Pass Passenger Bar Skeleton */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-5 py-3">
          <div className="h-4 w-36 animate-pulse rounded-sm bg-secondary" />
          <div className="h-4 w-20 animate-pulse rounded-sm bg-secondary" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 bg-surface px-5 py-4">
          <div className="space-y-2">
            <div className="h-3 w-28 animate-pulse rounded-sm bg-secondary" />
            <div className="h-5 w-44 animate-pulse rounded-sm bg-secondary" />
          </div>
          <div className="h-8 w-28 animate-pulse rounded-md bg-secondary" />
        </div>
      </Card>

      {/* Trip Card Skeletons */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {[1, 2, 3].map((idx) => (
          <Card key={idx} className="overflow-hidden border-border bg-card">
            <div className="flex items-center justify-between border-b border-border bg-secondary/40 px-4 py-2.5">
              <div className="h-3.5 w-24 animate-pulse rounded-sm bg-secondary" />
              <div className="h-5 w-16 animate-pulse rounded-sm bg-secondary" />
            </div>
            <div className="space-y-3 p-5">
              <div className="h-5 w-3/4 animate-pulse rounded-sm bg-secondary" />
              <div className="h-3.5 w-1/2 animate-pulse rounded-sm bg-secondary" />
            </div>
            <div className="boarding-perforation" />
            <div className="flex items-center justify-between bg-surface px-5 py-3">
              <div className="h-3.5 w-28 animate-pulse rounded-sm bg-secondary" />
              <div className="h-7 w-20 animate-pulse rounded-sm bg-secondary" />
            </div>
          </Card>
        ))}
      </div>
    </main>
  );
}
