import { Card } from "@/components/ui/card";

export default function TripDetailLoading() {
  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl space-y-6 px-4 py-8">
      {/* Top Navigation Skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="h-8 w-32 animate-pulse rounded-md bg-secondary" />
        <div className="flex flex-wrap gap-2">
          <div className="h-8 w-24 animate-pulse rounded-md bg-secondary" />
          <div className="h-8 w-20 animate-pulse rounded-md bg-secondary" />
          <div className="h-8 w-24 animate-pulse rounded-md bg-secondary" />
          <div className="h-8 w-24 animate-pulse rounded-md bg-secondary" />
        </div>
      </div>

      {/* Boarding Pass Header Skeleton */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-5 py-3">
          <div className="h-4 w-44 animate-pulse rounded-sm bg-secondary" />
          <div className="h-5 w-16 animate-pulse rounded-sm bg-secondary" />
        </div>
        <div className="space-y-3 p-6">
          <div className="h-3.5 w-32 animate-pulse rounded-sm bg-secondary" />
          <div className="h-7 w-64 animate-pulse rounded-sm bg-secondary" />
          <div className="h-4 w-48 animate-pulse rounded-sm bg-secondary" />
        </div>
        <div className="boarding-perforation" />
        <div className="flex items-center justify-between bg-white px-6 py-3">
          <div className="h-3.5 w-40 animate-pulse rounded-sm bg-secondary" />
          <div className="h-3.5 w-52 animate-pulse rounded-sm bg-secondary" />
        </div>
      </Card>

      {/* Two-Column Itinerary & Wishlist Skeleton */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          {[1, 2].map((day) => (
            <Card key={day} className="overflow-hidden border-border bg-white">
              <div className="flex items-center justify-between border-b border-border bg-secondary/40 px-4 py-2.5">
                <div className="h-4 w-32 animate-pulse rounded-sm bg-secondary" />
                <div className="h-7 w-20 animate-pulse rounded-sm bg-secondary" />
              </div>
              <div className="space-y-3 p-4">
                <div className="h-16 animate-pulse rounded-md bg-card" />
                <div className="h-16 animate-pulse rounded-md bg-card" />
              </div>
            </Card>
          ))}
        </div>

        <Card className="overflow-hidden border-border bg-card">
          <div className="border-b border-border bg-secondary/40 px-4 py-2.5">
            <div className="h-4 w-28 animate-pulse rounded-sm bg-secondary" />
          </div>
          <div className="space-y-2 bg-white p-4">
            <div className="h-14 animate-pulse rounded-md bg-card" />
            <div className="h-14 animate-pulse rounded-md bg-card" />
          </div>
        </Card>
      </div>
    </main>
  );
}
