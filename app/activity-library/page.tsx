import type { Metadata } from "next";
import ActivityLibrary from "../components/home/activity-library";

export const metadata: Metadata = {
  title: "Activity Library",
  description: "Browse sample guided activities and reflective prompts for practitioner-led sessions.",
};

export default function ActivityLibraryPage() {
  return <ActivityLibrary />;
}
