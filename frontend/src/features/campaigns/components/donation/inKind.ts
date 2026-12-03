export type InKindPoint = {
  id: string; address: string; receivingHours: string; contact: string;
  opensAt: string | null; closesAt: string | null; opensOn: string | null;
  closesOn: string | null; timezone: string | null;
};

export type InKindAppointment = {
  id: string; campaignId: string; budgetItemId: string; targetName: string;
  quantity: number; receivedQuantity: number; unit: string; status: string;
  scheduledAt: string | null; expiresAt: string | null; completedAt: string | null;
};

export const defaultReceivingTimezone = "Asia/Ho_Chi_Minh";

export function appointmentTime(value: string, timeZone: string) {
  const nominal = new Date(value + ":00Z");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || Number.isNaN(+nominal) ||
      nominal.toISOString().slice(0, 16) !== value) throw new Error("Ngày giờ giao không hợp lệ.");

  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const wallTime = (instant: number) => format.format(new Date(instant)).replace(" ", "T");
  let instant = +nominal;
  for (let attempt = 0; attempt < 3; attempt++) {
    const wall = wallTime(instant);
    if (wall === value) return new Date(instant).toISOString();
    instant += +nominal - Date.parse(wall + ":00Z");
  }
  throw new Error("Giờ này không tồn tại tại điểm tiếp nhận. Hãy chọn giờ khác.");
}

export function displayReceivingTime(value: string, timeZone: string | null | undefined, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: timeZone ?? defaultReceivingTimezone, dateStyle: "medium", timeStyle: "short",
  }).format(new Date(value));
}
