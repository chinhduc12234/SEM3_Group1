"use client";
import Link from "next/link";
import accountStyles from "@/features/account/Account.module.css";
import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from "react";
import Protected from "@/features/auth/components/Protected";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { api, apiBlob } from "@/shared/api/api";
import { LocalizedTree } from "@/shared/i18n/LocalizedTree";

type UserProfile = {
  id: string;
  email: string | null;
  fullName: string;
  phoneNumber: string | null;
  address: string | null;
  dateOfBirth: string | null;
  hasAvatar: boolean;
};

function AccountPage() {
  const { user, updateUser } = useAuth();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [avatarUrl, setAvatarUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  const loadAvatar = useCallback(async () => {
    let objectUrl = "";
    try {
      const blob = await apiBlob(`/api/auth/profile/avatar?v=${Date.now()}`);
      objectUrl = URL.createObjectURL(blob);
    } catch {
      objectUrl = "";
    }
    setAvatarUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return objectUrl;
    });
  }, []);

  useEffect(() => {
    let active = true;
    api<UserProfile>("/api/auth/profile/details")
      .then((result) => {
        if (active) setProfile(result);
      })
      .catch((ex) => {
        if (active) setError((ex as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    void loadAvatar();
    return () => {
      active = false;
    };
  }, [loadAvatar]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void loadAvatar();
    };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [loadAvatar]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const updated = await api<UserProfile>("/api/auth/profile/details", {
        method: "PUT",
        body: JSON.stringify({
          fullName: profile.fullName.trim(),
          email: profile.email?.trim(),
          phoneNumber: profile.phoneNumber?.trim() || null,
          address: profile.address?.trim() || null,
          dateOfBirth: profile.dateOfBirth || null,
        }),
      });
      setProfile(updated);
      if (user)
        updateUser({ ...user, fullName: updated.fullName, email: updated.email ?? user.email });
      setMessage("Thông tin cá nhân đã được cập nhật.");
    } catch (ex) {
      setError((ex as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function uploadAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setMessage("");
    if (file.size > 5 * 1024 * 1024) {
      setError("Ảnh cần có dung lượng dưới 5 MB.");
      return;
    }
    if (!/image\/(jpeg|png|webp)/i.test(file.type)) {
      setError("Chọn ảnh JPEG, PNG hoặc WebP.");
      return;
    }
    setAvatarBusy(true);
    try {
      const form = new FormData();
      form.append("avatar", file);
      await api("/api/auth/profile/avatar", { method: "PUT", body: form });
      await loadAvatar();
      setProfile((current) => (current ? { ...current, hasAvatar: true } : current));
      window.dispatchEvent(new Event("giveaid-profile-avatar-updated"));
      setMessage("Ảnh đại diện đã được cập nhật.");
    } catch (ex) {
      setError((ex as Error).message);
    } finally {
      setAvatarBusy(false);
    }
  }

  async function removeAvatar() {
    setAvatarBusy(true);
    setError("");
    setMessage("");
    try {
      await api("/api/auth/profile/avatar", { method: "DELETE" });
      setAvatarUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return "";
      });
      setProfile((current) => (current ? { ...current, hasAvatar: false } : current));
      window.dispatchEvent(new Event("giveaid-profile-avatar-updated"));
      setMessage("Đã gỡ ảnh đại diện.");
    } catch (ex) {
      setError((ex as Error).message);
    } finally {
      setAvatarBusy(false);
    }
  }

  const displayName = profile?.fullName || user?.fullName || "Người dùng";
  const initials = displayName
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  return (
    <LocalizedTree>
      <div className={accountStyles.userProfilePage}>
        <div className={accountStyles.userProfileHeading}>
          <div>
            <p className="eyebrow">KHÔNG GIAN CỦA BẠN</p>
            <h1>Hồ sơ cá nhân</h1>
            <p>Quản lý thông tin liên hệ và cách bạn xuất hiện trên Give-AID.</p>
          </div>
          <span className={accountStyles.userProfilePrivate}>
            🔒 Chỉ bạn xem được thông tin cá nhân
          </span>
        </div>

        <section className={accountStyles.userProfileCover} aria-label="Ảnh bìa hồ sơ">
          <span>GIVE-AID · KẾT NỐI NHỮNG ĐIỀU TỐT ĐẸP</span>
        </section>
        <section className={`${accountStyles.userProfileCard} ${accountStyles.userProfileIntro}`}>
          <div className={accountStyles.userAvatarWrap}>
            <div className={accountStyles.userAvatar}>
              {avatarUrl ? (
                <img src={avatarUrl} alt={`Ảnh đại diện của ${displayName}`} />
              ) : (
                <span>{initials}</span>
              )}
            </div>
            <label className={accountStyles.userAvatarUpload}>
              {avatarBusy ? "Đang tải…" : "Đổi ảnh đại diện"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={uploadAvatar}
                disabled={avatarBusy}
              />
            </label>
            {profile?.hasAvatar && (
              <button
                type="button"
                className={accountStyles.userAvatarRemove}
                onClick={removeAvatar}
                disabled={avatarBusy}
              >
                Gỡ ảnh
              </button>
            )}
          </div>
          <div className={accountStyles.userProfileSummary}>
            <span className={accountStyles.userProfileKicker}>TÀI KHOẢN GIVE-AID</span>
            <h2 translate={profile?.fullName || user?.fullName ? "no" : undefined}>{displayName}</h2>
            <p>{profile?.email || user?.email}</p>
            <span className={accountStyles.userMemberBadge}>Thành viên cộng đồng</span>
          </div>
          <div className={accountStyles.userProfileEditHint}>
            <span>✦</span>
            <p>Thông tin chính xác giúp mọi người dễ kết nối và đồng hành cùng bạn.</p>
          </div>
        </section>

        <div className={accountStyles.userProfileColumns}>
          <section
            className={`${accountStyles.userProfileCard} ${accountStyles.userProfileDetails}`}
          >
            <div className={accountStyles.userSectionHeading}>
              <h2>Thông tin cá nhân</h2>
            </div>
            {loading ? (
              <p className={accountStyles.userProfileMuted}>Đang tải hồ sơ…</p>
            ) : (
              profile && (
                <form onSubmit={saveProfile}>
                  <div className={accountStyles.userFormGrid}>
                    <div className={accountStyles.userField}>
                      <label htmlFor="account-profile-name">Họ và tên</label>
                      <input
                        id="account-profile-name"
                        required
                        minLength={2}
                        maxLength={200}
                        autoComplete="name"
                        value={profile.fullName}
                        onChange={(e) => setProfile({ ...profile, fullName: e.target.value })}
                      />
                    </div>
                    <div className={accountStyles.userField}>
                      <label htmlFor="account-profile-email">Email</label>
                      <input
                        id="account-profile-email"
                        aria-describedby="account-profile-email-hint"
                        required
                        type="email"
                        maxLength={256}
                        autoComplete="email"
                        value={profile.email ?? ""}
                        onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                      />
                      <small id="account-profile-email-hint">Email đăng nhập tài khoản.</small>
                    </div>
                    <div className={accountStyles.userField}>
                      <label htmlFor="account-profile-phone">Số điện thoại</label>
                      <input
                        id="account-profile-phone"
                        type="tel"
                        maxLength={25}
                        autoComplete="tel"
                        placeholder="Ví dụ: 0912 345 678"
                        value={profile.phoneNumber ?? ""}
                        onChange={(e) => setProfile({ ...profile, phoneNumber: e.target.value })}
                      />
                    </div>
                    <div className={accountStyles.userField}>
                      <label htmlFor="account-profile-birth">Ngày sinh</label>
                      <input
                        id="account-profile-birth"
                        aria-describedby="account-profile-birth-hint"
                        type="date"
                        autoComplete="bday"
                        value={profile.dateOfBirth?.slice(0, 10) ?? ""}
                        onChange={(e) => setProfile({ ...profile, dateOfBirth: e.target.value })}
                      />
                      <small id="account-profile-birth-hint">Chỉ hiển thị với bạn.</small>
                    </div>
                    <div className={accountStyles.userFieldFull}>
                      <label htmlFor="account-profile-address">Địa chỉ</label>
                      <textarea
                        id="account-profile-address"
                        rows={3}
                        maxLength={400}
                        autoComplete="street-address"
                        placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố"
                        value={profile.address ?? ""}
                        onChange={(e) => setProfile({ ...profile, address: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className={accountStyles.userProfileFormFooter}>
                    <button type="submit" disabled={busy || loading}>{busy ? "Đang lưu…" : "Lưu hồ sơ"}</button>
                  </div>
                </form>
              )
            )}
          </section>

          <aside className={accountStyles.userProfileSide}>
            <section
              className={`${accountStyles.userProfileCard} ${accountStyles.userProfileAbout}`}
            >
              <h2>Quyền riêng tư</h2>
              <p>Thông tin của bạn được dùng để liên hệ về hoạt động Give-AID.</p>
              <Link href="/account/policies" className={accountStyles.userProfilePolicyLink}>
                Chính sách <span aria-hidden="true">→</span>
              </Link>
            </section>
          </aside>
        </div>
        {error && (
          <p className={`${accountStyles.userProfileAlert} error`} role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className={`${accountStyles.userProfileAlert} success`} role="status">
            {message}
          </p>
        )}
      </div>
    </LocalizedTree>
  );
}

export default function AccountProfileScreen() {
  return (
    <Protected>
      <AccountPage />
    </Protected>
  );
}
