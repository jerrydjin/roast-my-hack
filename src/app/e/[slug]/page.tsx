import { Suspense } from "react";
import { EventView } from "./EventView";

export default function EventPage() {
  return (
    <Suspense fallback={<main className="mx-auto w-full max-w-7xl flex-1 px-6 py-10" />}>
      <EventView />
    </Suspense>
  );
}
