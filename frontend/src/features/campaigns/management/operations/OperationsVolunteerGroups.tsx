import { Checklist, dayLabel, field, quantity, replace } from "./OperationsFields";
import type { EditPlan, OperationsView, Plan, VolunteerGroup } from "./operationsTypes";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";
import styles from "../CampaignManagement.module.css";

export default function OperationsVolunteerGroups({ plan, view, activities, teams, edit }: {
  plan: Plan; view: OperationsView; activities: { day: Plan["days"][number]; activity: Plan["days"][number]["activities"][number] }[];
  teams: { id: string; name: string }[]; edit: EditPlan;
}) {
  const hasActiveCategories = view.volunteerGroupCategories.some((category) => category.isActive !== false);
  function moveGroup(index: number, offset: number) {
    edit((current) => {
      const groups = [...current.volunteerGroups];
      [groups[index], groups[index + offset]] = [groups[index + offset], groups[index]];
      return { ...current, volunteerGroups: groups };
    });
  }

  return <LocalizedTree>
    <p className="muted">Hệ thống tự tuyển theo thứ tự nhóm bên dưới, từ trên xuống.</p>
    <label>Ngày mở tuyển tình nguyện
      <input type="date" value={plan.recruitmentOpensOn ?? ""} disabled={!view.canEdit}
        onChange={(event) => edit((current) => ({ ...current, recruitmentOpensOn: event.target.value || null }))} />
      <small>Để trống để nhận đăng ký ngay khi công bố chương trình.</small>
    </label>
    {plan.volunteerGroups.length === 0 && <p>Chưa có nhóm tình nguyện.</p>}
    {plan.volunteerGroups.map((group, index) => {
      function update(values: Partial<VolunteerGroup>) {
        edit((p) => ({ ...p, volunteerGroups: replace(p.volunteerGroups, group.id, values) }));
      }
      const linkedActivity = activities.find(({ activity }) => activity.id === group.activityId)?.activity;
      const eligibleTeams = teams.filter(({ id }) => group.activityIds
        ? activities.every(({ activity }) => !group.activityIds?.includes(activity.id) || activity.teamIds.includes(id))
        : !linkedActivity || linkedActivity.teamIds.includes(id));
      const selectedTeam = plan.teams.find((team) => team.id === group.teamId);
      return <div className={styles.operationsItem} key={group.id}>
        <h4>{group.name || "Nhóm chưa đặt tên"}</h4>
        <div className={styles.operationsFields}>
          {field("Tên nhóm", group.name, (name) => update({ name }))}
          <label>Loại nhóm
            <select value={group.categoryId} onChange={(e) => update({ categoryId: e.target.value })}>
              <option value="">Chọn loại nhóm</option>
              {view.volunteerGroupCategories.filter(({ id, isActive }) => isActive !== false || id === group.categoryId)
                .map(({ id, name, isActive }) => <option key={id} value={id}>{name}{isActive === false && " (ngừng sử dụng)"}</option>)}
              {group.categoryId && !view.volunteerGroupCategories.some(({ id }) => id === group.categoryId) &&
                <option value={group.categoryId}>{group.categoryId}</option>}
            </select>
          </label>
          {quantity("Số tình nguyện viên dự kiến", group.volunteerCount, (volunteerCount) => update({ volunteerCount }))}
          <label><input type="checkbox" checked={group.isPriority ?? false} onChange={(event) => update({ isPriority: event.target.checked })} /> Nhóm ưu tiên khi chốt đội hình</label>
          <label>Mức xác nhận tối thiểu để bắt đầu
            <input type="number" min={0} max={group.volunteerCount} value={group.minimumConfirmed ?? ""}
              placeholder={group.isPriority ? String(group.volunteerCount) : "0"}
              onChange={(event) => update({ minimumConfirmed: event.target.value === "" ? null : event.target.valueAsNumber })} />
          </label>
          <label>Cách duyệt hồ sơ<select value={group.requiresReview ? "manual" : "auto"}
            onChange={(event) => update({ requiresReview: event.target.value === "manual" })}>
            <option value="auto">Tự động khi đủ điều kiện</option>
            <option value="manual">Điều phối viên duyệt thủ công</option>
          </select></label>
          <label><input type="checkbox" checked={group.activityIds != null}
            onChange={(event) => update(event.target.checked
              ? { activityIds: group.activityId ? [group.activityId] : [], dayId: null, activityId: null }
              : { activityIds: null })} /> Phân công nhiều hoạt động</label>
          {group.activityIds == null && <>
          <label>Ngày tham gia
            <select value={group.dayId ?? ""} onChange={(e) => update({ dayId: e.target.value || null, activityId: null })}>
              <option value="">Chọn ngày</option>
              {plan.days.map((day, index) => <option key={day.id} value={day.id}>{dayLabel(day, index)}</option>)}
            </select>
          </label>
          <label>Hoạt động hỗ trợ
            <select value={group.activityId ?? ""} onChange={(e) => {
              const item = activities.find(({ activity }) => activity.id === e.target.value);
              const teamId = item && !item.activity.teamIds.includes(group.teamId ?? "") ? null : group.teamId;
              update({ activityId: item?.activity.id ?? null, dayId: item?.day.id ?? group.dayId, teamId });
            }}>
              <option value="">Hỗ trợ cả ngày</option>
              {activities.filter(({ day }) => !group.dayId || day.id === group.dayId).map(({ day, activity }) =>
                <option key={activity.id} value={activity.id}>{day.title} · {activity.title || "Hoạt động chưa đặt tên"}</option>)}
            </select>
          </label>
          </>}
          <label>Đội phụ trách
            <select value={group.teamId ?? ""} onChange={(e) => update({ teamId: e.target.value || null })}>
              <option value="">Chọn đội</option>
              {eligibleTeams.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
            {selectedTeam && <small>Chỉ tiêu của đội: {selectedTeam.volunteersNeeded} người.</small>}
            {linkedActivity && !eligibleTeams.length && <small>Hãy gán đội cho hoạt động trước.</small>}
          </label>
          {field("Ghi chú", group.notes, (notes) => update({ notes }), "textarea")}
        </div>
        {group.activityIds != null && <Checklist label="Lịch hoạt động của nhóm"
          options={activities.filter(({ activity }) => group.teamId && activity.teamIds.includes(group.teamId))
            .map(({ day, activity }) => ({ id: activity.id, name: dayLabel(day, plan.days.indexOf(day)) + " · " + activity.title }))}
          values={group.activityIds} change={(activityIds) => update({ activityIds })} />}
        {view.canEdit && <div className={styles.operationsActions}>
          <button type="button" className="quiet" disabled={index === 0} onClick={() => moveGroup(index, -1)}>Chuyển lên</button>
          <button type="button" className="quiet" disabled={index === plan.volunteerGroups.length - 1} onClick={() => moveGroup(index, 1)}>Chuyển xuống</button>
          <button type="button" className="quiet" onClick={() => edit((p) => ({
            ...p, volunteerGroups: p.volunteerGroups.filter((item) => item.id !== group.id),
          }))}>Bỏ nhóm</button>
        </div>}
      </div>;
    })}
    {view.canEdit && !hasActiveCategories && <p>Chưa có loại nhóm tình nguyện đang sử dụng.</p>}
    {view.canEdit && <button type="button" className="secondary" disabled={!hasActiveCategories} onClick={() => edit((p) => {
      let index = 1;
      while (p.volunteerGroups.some((group) => group.name === `Nhóm ${index}`)) index++;
      return { ...p, volunteerGroups: [...p.volunteerGroups, {
        id: crypto.randomUUID(), categoryId: "", name: `Nhóm ${index}`, volunteerCount: 1,
        dayId: null, activityId: null, teamId: null, notes: "",
      }] };
    })}>Thêm nhóm tình nguyện</button>}
  </LocalizedTree>;
}
