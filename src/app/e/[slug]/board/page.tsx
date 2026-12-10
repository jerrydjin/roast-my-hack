import { Suspense } from "react";
import { BoardView } from "./BoardView";

export default function BoardPage() {
  return (
    <Suspense fallback={<main className="flex-1" />}>
      <BoardView />
    </Suspense>
  );
}
