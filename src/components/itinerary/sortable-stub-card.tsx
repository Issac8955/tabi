"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ItineraryStubCard } from "@/components/itinerary/itinerary-stub-card";
import type { ItineraryItemWithVotes } from "@/services/itinerary";
import type { TripDayRecord } from "@/services/trips";

interface SortableStubCardProps {
  item: ItineraryItemWithVotes;
  destination: string;
  tripStartDate: string;
  days: TripDayRecord[];
  canEdit: boolean;
  canDrag: boolean;
  isOffline?: boolean;
  isFirst: boolean;
  isLast: boolean;
  isBusy: boolean;
  hasTimeOverlap?: boolean;
  isHighlighted?: boolean;
  commentCount?: number;
  onEdit: (item: ItineraryItemWithVotes) => void;
  onDelete: (item: ItineraryItemWithVotes) => void;
  onReorder: (itemId: string, direction: "up" | "down") => void;
  onMoveToWishlist: (item: ItineraryItemWithVotes) => void;
  onDemoteToPlanB?: (item: ItineraryItemWithVotes) => void;
  onScheduleToDay: (item: ItineraryItemWithVotes, tripDayId: string) => void;
  onToggleVote: (itemId: string) => void;
  onOpenComments?: (item: ItineraryItemWithVotes) => void;
}

export function SortableStubCard(props: SortableStubCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: props.item.id,
    disabled: !props.canEdit || !props.canDrag || props.isBusy,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style}>
      <ItineraryStubCard
        {...props}
        isDragging={isDragging}
        dragHandleAttributes={attributes}
        dragHandleListeners={listeners}
      />
    </div>
  );
}
