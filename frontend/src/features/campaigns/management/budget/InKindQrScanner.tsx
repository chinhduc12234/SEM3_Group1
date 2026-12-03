"use client";

import { useEffect, useRef } from "react";
import type { IScannerControls } from "@zxing/browser";

export default function InKindQrScanner({ onRead, onFailure }: {
  onRead: (value: string) => void;
  onFailure: () => void;
}) {
  const preview = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let active = true;
    let controls: IScannerControls | undefined;
    const video = preview.current;
    if (!video) return;
    import("@zxing/browser").then(async ({ BrowserQRCodeReader }) => {
      if (!active) return;
      const reader = new BrowserQRCodeReader();
      controls = await reader.decodeFromConstraints({ audio: false, video: { facingMode: { ideal: "environment" } } },
        video, (result, _, current) => {
          if (!active || !result) return;
          active = false;
          current.stop();
          onRead(result.getText());
        });
      if (!active) controls.stop();
    }).catch(() => {
      if (active) onFailure();
    });
    return () => {
      active = false;
      controls?.stop();
    };
  }, [onRead, onFailure]);

  return <video ref={preview} autoPlay muted playsInline aria-label="Camera quét mã lịch giao"
    style={{ width: "100%", maxWidth: "26rem", background: "#142019" }} />;
}
