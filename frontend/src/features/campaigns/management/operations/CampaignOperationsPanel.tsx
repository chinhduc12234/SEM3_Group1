import { confirmAction, toast } from "@/shared/ui/feedback";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/shared/api/api";
import { formatCampaignDate } from "../../formatCampaignDate";
import styles from "../CampaignManagement.module.css";
import CampaignOperationsSummary from "./CampaignOperationsSummary";
import CampaignRouteMap from "../../components/itinerary/CampaignRouteMap";
import type { Campaign } from "../../types/campaigns";
import { operationsRouteStops } from "./operationsRouteStops";
import ops from "./OperationsDashboard.module.css";
import { ManagementSections } from "../components/ManagementFlow";
import flow from "../components/ManagementFlow.module.css";
import OperationsStatusBadge from "./OperationsStatusBadge";
import { useActivityPhotoReports } from "./ActivityPhotoReports";
import AttendanceForm from "./AttendanceForm";
import OperationsDays from "./OperationsDays";
import OperationsActivities from "./OperationsActivities";
import OperationsTeams from "./OperationsTeams";
import OperationsVolunteerGroups from "./OperationsVolunteerGroups";
import { dayLabel, replace } from "./OperationsFields";
import type { Attendance, Day, OperationsTab, OperationsView, Plan } from "./operationsTypes";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import { useLocale } from "@/shared/i18n/LocaleProvider";

export default function CampaignOperationsPanel({ campaign, groupsOnly = false }: { campaign: Campaign; groupsOnly?: boolean }) {
  const { t } = useLocale();
  const { id: campaignId, startDate, endDate } = campaign;
  const router = useRouter();
  const destination = `/organizations/${campaign.organizationId}/manage/${groupsOnly ? "operations" : "volunteers"}/${campaignId}`;
  const [view, setView] = useState<OperationsView>();
  const [plan, setPlan] = useState<Plan>();
  const [operationsTab, setTab] = useState<OperationsTab>(campaign.status === "PUBLISHED" ? "activities" : "days");
  const tab = groupsOnly ? "volunteerGroups" : operationsTab;
  const [dayId, setDayId] = useState("");
  const [pinDayId, setPinDayId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const summaryRef = useRef<HTMLDivElement>(null);
  const focusSummary = useRef(false);
  const endpoint = `/api/campaigns/${campaignId}/operations`;
  const photoReports = useActivityPhotoReports(campaignId, !groupsOnly);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api<OperationsView>(endpoint, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      setView(result);
      setPlan(result.plan);
    }).catch((e: Error) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [endpoint, retry]);
  useEffect(() => {
    if (view?.confirmedAt && focusSummary.current) {
      focusSummary.current = false;
      summaryRef.current?.focus();
    }
  }, [view?.confirmedAt]);

  function edit(change: (current: Plan) => Plan) {
    setPlan((current) => current && change(current));
  }

  async function save(confirm: boolean, finishedDay?: Day) {
    if (!view?.canEdit || !plan || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<OperationsView>(endpoint, {
        method: "PUT",
        body: JSON.stringify({ version: view.version, plan: finishedDay
          ? { ...plan, days: replace(plan.days, finishedDay.id, { activitiesDone: true }) } : plan, confirm }),
      });
      focusSummary.current = confirm && !groupsOnly;
      if (focusSummary.current) setTab("overview");
      setView(result);
      setPlan(result.plan);
      if (finishedDay) {
        const days = result.plan.days;
        const index = days.findIndex((day) => day.id === finishedDay.id);
        const next = [...days.slice(index + 1), ...days.slice(0, index)].find((day) => !day.activitiesDone);
        setDayId(next?.id ?? finishedDay.id);
      }
      toast.success(confirm ? "Đã xác nhận kế hoạch vận hành." : finishedDay
        ? "Đã lưu hoạt động của ngày." : "Đã lưu bản nháp vận hành.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveAttendance(activityId: string, attendance: Attendance) {
    if (!view?.canRecordAttendance || plan !== view.plan || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<OperationsView>(`${endpoint}/activities/${activityId}/attendance`, {
        method: "PUT", body: JSON.stringify({ version: view.version, attendance }),
      });
      setView(result);
      setPlan(result.plan);
      toast.success("Đã lưu quân số hoạt động.");
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function isOutside(date: string | null) {
    return !!date && ((!!startDate && date < startDate) || (!!endDate && date > endDate));
  }

  function removeDay(day: Day) {
    edit((p) => ({
      ...p, days: p.days.filter((item) => item.id !== day.id), volunteerGroups: p.volunteerGroups.map((r) =>
        r.activityIds ? { ...r, activityIds: r.activityIds.filter((id) => !day.activities.some((a) => a.id === id)) }
          : r.dayId === day.id ? { ...r, dayId: null, activityId: null } : r),
    }));
  }

  const confirmed = view?.confirmedAt;
  const selectedDay = plan?.days.find((day) => day.id === dayId) ?? plan?.days[0];
  const activities = plan?.days.flatMap((day) => day.activities.map((activity) => ({ day, activity }))) ?? [];
  const teams = plan?.teams.map((team) => ({ id: team.id, name: team.name || "Đội chưa đặt tên" })) ?? [];
  const sectionHelp = {
    overview: ["Kế hoạch đã xác nhận", "Xem lịch và đội theo bản đã xác nhận."],
    days: ["Ngày triển khai", "Thêm ngày, địa điểm và mục tiêu của từng ngày."],
    activities: ["Hoạt động theo ngày", "Chọn ngày rồi mở một hoạt động để xem giờ, người phụ trách và nhiệm vụ."],
    teams: ["Đội và nhân sự", "Chọn trưởng đội và phân bổ nhân sự theo nhiệm vụ."],
    route: ["Bản đồ triển khai", "Xem các địa điểm trong kế hoạch."],
    attendance: ["Ghi nhận quân số", "Mở một hoạt động để nhập số người tham gia thực tế."],
    volunteerGroups: ["Nhóm tình nguyện", "Gắn nhóm với đội và các hoạt động cần tình nguyện viên."],
  } as const;

  return <LocalizedTree><section data-ui="surface" className={ops.surface} aria-labelledby="operations-title">
    <header className={ops.panelHeader}>
      <div><h2 id="operations-title">{groupsOnly ? "Cấu hình nhóm tình nguyện" : "Kế hoạch vận hành"}</h2>
        {startDate && endDate && <p className="muted">{formatCampaignDate(startDate)} – {formatCampaignDate(endDate)}</p>}
      </div>
      <div className={ops.actions}>
        {view && <OperationsStatusBadge confirmedAt={view.confirmedAt} />}
        {campaign.status === "PLANNING" && <Link
          className={ops.listLink}
          href={destination}
          aria-disabled={busy}
          onNavigate={(event) => {
            if (busy) return event.preventDefault();
            if (!view || plan === view.plan) return;
            event.preventDefault();
            void confirmAction(t("Bạn có thay đổi chưa lưu. Rời trang này?"), true).then(confirmed => {
              if (confirmed) router.push(destination);
            });
          }}
        >{groupsOnly ? "Mở kế hoạch vận hành" : "Cấu hình nhóm tình nguyện"}</Link>}
      </div>
    </header>
    {error && <p className="notice error" role="alert">{error} <button type="button" className="quiet"
      disabled={busy} onClick={() => setRetry(retry + 1)}>Tải lại kế hoạch</button></p>}
    {!view && !error && <p role="status">Đang tải kế hoạch…</p>}
    {view && plan && <>
      {!groupsOnly && <ManagementSections items={([
        ["days", plan.days.length], ["activities", activities.length], ["teams", plan.teams.length],
        ["attendance", undefined], ["overview", undefined], ["route", undefined],
      ] as const).filter(([key]) => key === "attendance" ? view.canRecordAttendance : key === "overview" ? !!confirmed :
        key === "days" || key === "teams" ? view.canEdit : true)
        .map(([key, count]) => ({ key, title: sectionHelp[key][0], count }))}
        value={tab} onChange={setTab} label="Các phần kế hoạch vận hành" />}
      <div className={flow.sectionLead}><h3>{sectionHelp[tab][0]}</h3><p>{sectionHelp[tab][1]}</p></div>
      {confirmed && tab === "overview" && <div ref={summaryRef} tabIndex={-1}>
        <CampaignOperationsSummary view={view} />
        {plan !== view.plan && <p className="muted">Có thay đổi chưa lưu. Bản tổng quan đang hiển thị kế hoạch đã xác nhận.</p>}
      </div>}
      {tab === "route" && <CampaignRouteMap stops={operationsRouteStops(plan.days, campaign)} province="" />}
      {(tab === "days" || tab === "activities" || tab === "attendance") && selectedDay && (
        <label className={ops.dayPicker}>Chọn ngày
          <select value={selectedDay.id} disabled={busy} onChange={(e) => setDayId(e.target.value)}>
            {plan.days.map((day, index) => <option key={day.id} value={day.id}>{dayLabel(day, index)}</option>)}
          </select>
        </label>
      )}
      {tab === "attendance" && view.canRecordAttendance && selectedDay && <fieldset disabled={busy} className={styles.conceptForm}>
        {!selectedDay.activities.length && <p>Ngày này chưa có hoạt động.</p>}
        {selectedDay.activities.map((activity) => <details className={flow.disclosure} key={activity.id}>
          <summary>{activity.start?.slice(0, 5)} · {activity.title} · {activity.attendance ? "Đã ghi nhận" : "Chưa ghi nhận"}</summary>
          <div>
          <AttendanceForm key={JSON.stringify(activity.attendance ?? null)} activity={activity}
            disabled={plan !== view.plan} onSave={(counts) => void saveAttendance(activity.id, counts)} />
          </div>
        </details>)}
      </fieldset>}
      {selectedDay && isOutside(selectedDay.date) && (tab === "days" || tab === "activities") && (
        <div className={styles.operationsItem}>
          <strong>{selectedDay.extraApprovedAt ? "Ngày bổ sung đã được Owner duyệt" : "Ngày bổ sung ngoài khoảng đã duyệt"}</strong>
          {!selectedDay.extraApprovedAt && <p className="muted">Cần Owner duyệt trước khi xác nhận kế hoạch.</p>}
        </div>
      )}
      <fieldset className={styles.conceptForm} disabled={busy || (!view.canEdit && tab !== "activities")}>
        {tab === "days" && <OperationsDays plan={plan} view={view} selectedDay={selectedDay} campaign={campaign} pinDayId={pinDayId}
          setPinDayId={setPinDayId} setDayId={setDayId} isOutside={isOutside} edit={edit} removeDay={removeDay} busy={busy} />}
        {tab === "activities" && <OperationsActivities selectedDay={selectedDay} plan={plan} view={view} teams={teams}
          campaignId={campaignId} photoReports={photoReports} edit={edit} save={save} />}
        {tab === "teams" && <OperationsTeams plan={plan} view={view} edit={edit} />}
        {tab === "volunteerGroups" && <OperationsVolunteerGroups plan={plan} view={view} activities={activities} teams={teams} edit={edit} />}
        {view.canEdit && <div className={ops.saveBar}>
          <p>{busy ? "Đang lưu…" : plan !== view.plan ? "Có thay đổi chưa lưu" : "Đã đồng bộ kế hoạch"}</p>
          <div className={ops.actions}>
            <button type="button" className="secondary" onClick={() => void save(false)}>Lưu bản nháp vận hành</button>
            <button type="button" onClick={() => void save(true)}>Gửi xác nhận kế hoạch vận hành</button>
          </div>
        </div>}
      </fieldset>
    </>}
  </section></LocalizedTree>;
}
