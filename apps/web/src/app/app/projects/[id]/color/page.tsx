"use client";
import { useParams } from "next/navigation";
import { Suspense } from "react";
import { PhotoWorkspace } from "@/components/app/PhotoWorkspace";

function Page() {
  const { id } = useParams<{ id: string }>();
  return <PhotoWorkspace projectId={id} mode="color" />;
}

export default function ColorPage() {
  return <Suspense><Page /></Suspense>;
}
