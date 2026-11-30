import { ProgressTrack } from "@/shared/ui/StatusVisuals";

export function VolunteerCapacity({ target, assigned, confirmed }: { target: number; assigned: number; confirmed?: number }) {
  return <ProgressTrack limit={target} segments={confirmed == null ? [{ value: assigned, tone: "positive" }] : [
    { value: confirmed, tone: "positive" },
    { value: Math.max(0, assigned - confirmed), tone: "info" },
  ]} label={confirmed == null ? `Chỉ tiêu ${target} người, đã xếp ${assigned}` :
    `Chỉ tiêu ${target} người, đã xếp ${assigned}, đã xác nhận ${confirmed}`} />;
}
