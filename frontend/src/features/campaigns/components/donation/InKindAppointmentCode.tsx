"use client";

import { useEffect, useState } from "react";

export default function InKindAppointmentCode({ id }: { id: string }) {
  const [image, setImage] = useState<{ id: string; url: string }>();
  useEffect(() => {
    let active = true;
    import("qrcode").then(({ toDataURL }) => toDataURL(id, { width: 180, margin: 4 }))
      .then((url) => { if (active) setImage({ id, url }); })
      .catch(() => { /* The manual code stays available. */ });
    return () => { active = false; };
  }, [id]);

  return <div>
    {/* The QR image is generated locally from the appointment ID. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {image?.id === id && <img width={180} height={180} src={image.url} alt="Mã QR lịch giao hiện vật" />}
    <div>Mã lịch giao <code>{id}</code></div>
  </div>;
}
