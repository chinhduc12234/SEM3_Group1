"use client";
import avatarStyles from "@/shared/ui/AccountAvatar.module.css";
import { useEffect, useState } from "react";
import { apiBlob } from "@/shared/api/api";

export default function AccountAvatar({ userId, name }: { userId: string; name: string }) {
  const [url, setUrl] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const refresh = () => setVersion((value) => value + 1);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("giveaid-profile-avatar-updated", refresh);
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("giveaid-profile-avatar-updated", refresh);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);
  useEffect(() => {
    let active = true;
    let objectUrl = "";
    apiBlob(`/api/auth/profile/avatar?v=${version}`)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (active) setUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => {
        if (active) setUrl("");
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [userId, version]);
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  return (
    <span className={avatarStyles.accountAvatar} data-ga-account-avatar="" aria-hidden="true">
      {url ? <img src={url} alt="" /> : <span>{initials || "U"}</span>}
    </span>
  );
}
