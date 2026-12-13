import FileIncidentsScreen from "@/features/file-incidents/FileIncidentsScreen";
import Protected from "@/features/auth/components/Protected";

export default function Page() {
  return <Protected><FileIncidentsScreen /></Protected>;
}
