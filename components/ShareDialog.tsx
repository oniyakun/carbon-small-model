"use client";

import {
  Check,
  Copy,
  Download,
  ExternalLink,
  ImageDown,
  LoaderCircle,
  Share2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type {
  AnswerRecord,
  AppState,
  QuestionRecord,
} from "@/lib/types";
import "./secondary.css";

type Act = (
  action: string,
  payload?: Record<string, unknown>,
) => Promise<unknown>;

function unwrapId(result: unknown) {
  if (
    result &&
    typeof result === "object" &&
    "ok" in result &&
    "data" in result
  ) {
    const data = (result as { data?: { id?: unknown } }).data;
    return typeof data?.id === "string" ? data.id : null;
  }
  if (result && typeof result === "object" && "id" in result) {
    const id = (result as { id?: unknown }).id;
    return typeof id === "string" ? id : null;
  }
  return null;
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function wrapCanvasText(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
) {
  const clean = text.replace(/\s+/g, " ").trim();
  const lines: string[] = [];
  let current = "";
  for (const character of Array.from(clean)) {
    const next = current + character;
    if (context.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = character;
      if (lines.length === maxLines) break;
    } else {
      current = next;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && clean.length > lines.join("").length) {
    let last = lines[maxLines - 1];
    while (last && context.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[maxLines - 1] = `${last}…`;
  }
  lines.forEach((line, index) => context.fillText(line, x, y + index * lineHeight));
  return y + lines.length * lineHeight;
}

function renderShareCard({
  question,
  answer,
  deviceName,
}: {
  question: QuestionRecord;
  answer: AnswerRecord;
  deviceName: string;
}) {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("浏览器无法生成分享卡片");

  const gradient = context.createLinearGradient(0, 0, 1200, 630);
  gradient.addColorStop(0, "#111211");
  gradient.addColorStop(0.62, "#191a19");
  gradient.addColorStop(1, "#252118");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 1200, 630);

  const glow = context.createRadialGradient(1010, 80, 0, 1010, 80, 330);
  glow.addColorStop(0, "rgba(255, 190, 67, 0.26)");
  glow.addColorStop(0.52, "rgba(255, 190, 67, 0.08)");
  glow.addColorStop(1, "rgba(255, 190, 67, 0)");
  context.fillStyle = glow;
  context.fillRect(0, 0, 1200, 630);

  context.fillStyle = "rgba(255,255,255,0.055)";
  for (let index = 0; index < 16; index += 1) {
    context.beginPath();
    context.arc(88 + index * 74, 585 - ((index * 37) % 96), 2 + (index % 3), 0, Math.PI * 2);
    context.fill();
  }

  context.fillStyle = "#f4f2ec";
  context.font =
    '700 31px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
  context.fillText("碳基小模型", 64, 70);
  context.fillStyle = "rgba(255,255,255,0.55)";
  context.font =
    '500 17px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
  context.fillText("100% 碳基参数 · 0% 硅基算力", 65, 100);

  context.textAlign = "right";
  context.fillStyle = "rgba(255,255,255,0.62)";
  context.font =
    '600 17px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
  context.fillText("真实人类作答", 1136, 75);
  context.textAlign = "left";

  roundedRect(context, 64, 140, 1072, 122, 26);
  context.fillStyle = "rgba(255,255,255,0.09)";
  context.fill();
  context.strokeStyle = "rgba(255,255,255,0.12)";
  context.lineWidth = 1.5;
  context.stroke();
  context.fillStyle = "rgba(255,255,255,0.48)";
  context.font =
    '600 15px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
  context.fillText("给碳基小模型的问题", 92, 176);
  context.fillStyle = "#f8f7f3";
  context.font =
    '600 26px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
  wrapCanvasText(context, question.text, 92, 219, 1016, 34, 2);

  roundedRect(context, 64, 286, 1072, 244, 28);
  context.fillStyle = "rgba(255,255,255,0.065)";
  context.fill();
  context.strokeStyle = "rgba(255,255,255,0.11)";
  context.lineWidth = 1.5;
  context.stroke();

  roundedRect(context, 92, 320, 86, 34, 9);
  context.fillStyle = "#171717";
  context.fill();
  context.fillStyle = "#f4f4f4";
  context.font =
    '700 15px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
  context.fillText("真实碳基", 105, 343);

  context.fillStyle = "#f4f4f4";
  context.font =
    '700 20px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
  context.fillText(answer.worker_name || "匿名碳基小模型", 198, 339);
  context.fillStyle = "#a0a0a0";
  context.font =
    '500 14px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
  const seconds = answer.duration_secs
    ? `思考了 ${answer.duration_secs} 秒`
    : "刚刚完成一次碳基推理";
  context.fillText(
    `${seconds}${answer.is_demo ? " · 演示模型" : ""}`,
    198,
    365,
  );

  context.fillStyle = "#f2f2f2";
  context.font =
    '500 24px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
  const answerText =
    answer.text ||
    (question.mode === "draw"
      ? "这次模型画了一张画，点开原页面看看它的碳基手笔。"
      : question.mode === "voice"
        ? "这次模型录了一段语音，点开原页面听听它的碳基声线。"
        : "模型留下了一份多模态回答，点开原页面查看。");
  wrapCanvasText(context, answerText, 97, 418, 1006, 38, 2);

  context.fillStyle = "rgba(255,255,255,0.58)";
  context.font =
    '500 16px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
  context.fillText(
    deviceName ? `${deviceName} 分享了一次碳基问答` : "来自碳基小模型的真实问答",
    64,
    580,
  );
  context.textAlign = "right";
  context.fillStyle = "rgba(255,255,255,0.72)";
  context.fillText("换你当模型 →", 1136, 580);
  context.textAlign = "left";

  return canvas.toDataURL("image/png");
}

export function ShareDialog({
  state,
  act,
  notify,
  question,
  answer,
  onClose,
}: {
  state: AppState;
  act: Act;
  notify: (message: string, type?: "ok" | "error") => void;
  question: QuestionRecord;
  answer: AnswerRecord;
  onClose: () => void;
}) {
  const [preview, setPreview] = useState("");
  const [shareId, setShareId] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const deviceName = state.device.display_name;
  const shareUrl = useMemo(() => {
    if (!shareId) return "";
    if (typeof window === "undefined") return `/s/${shareId}`;
    return `${window.location.origin}/s/${shareId}`;
  }, [shareId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        setPreview(renderShareCard({ question, answer, deviceName }));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "生成分享卡片失败");
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [answer, deviceName, question]);

  async function createShare() {
    if (!preview) return;
    setBusy(true);
    setError("");
    try {
      const result = await act("create_share", {
        questionId: question.id,
        answerId: answer.id,
        imageDataUrl: preview,
      });
      const id = unwrapId(result);
      if (!id) throw new Error("服务器没有返回分享编号");
      setShareId(id);
      notify("公开分享卡已生成");
    } catch (reason) {
      const message =
        reason instanceof Error ? reason.message : "分享卡生成失败";
      setError(message);
      notify(message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function copyUrl() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      notify("分享链接已复制");
    } catch {
      notify("复制失败，请手动选择链接", "error");
    }
  }

  function downloadCard() {
    if (!preview) return;
    const anchor = document.createElement("a");
    anchor.href = preview;
    anchor.download = `碳基小模型-${question.id.slice(0, 8)}.png`;
    anchor.click();
  }

  const shareText = `我问了碳基小模型：“${question.text.slice(0, 70)}”\n它的回答有点东西。`;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal-card wide share-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-dialog-title"
      >
        <div className="share-head">
          <div>
            <span className="sec-eyebrow">1200 × 630 分享卡片</span>
            <h2 id="share-dialog-title">把这次碳基回答分享出去</h2>
            <p>
              公开页只包含文字问答与品牌信息，不会公开原始语音、图片或作品文件。
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="关闭分享弹窗"
          >
            <X size={19} />
          </button>
        </div>

        <div className="share-preview">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="即将生成的分享卡片预览" />
          ) : (
            <div className="share-preview-loading">
              <LoaderCircle className="sec-spin" size={23} />
              正在排版分享卡…
            </div>
          )}
        </div>

        {error ? <p className="share-error">{error}</p> : null}

        {!shareId ? (
          <div className="share-action-row">
            <button
              type="button"
              className="ghost-btn"
              disabled={!preview}
              onClick={downloadCard}
            >
              <Download size={16} /> 下载图片
            </button>
            <button
              type="button"
              className="pill-btn"
              disabled={!preview || busy}
              onClick={() => void createShare()}
            >
              {busy ? (
                <LoaderCircle className="sec-spin" size={16} />
              ) : (
                <ImageDown size={16} />
              )}
              生成公开分享页
            </button>
          </div>
        ) : (
          <div className="share-success">
            <div className="share-url-row">
              <span>
                <Check size={15} /> 公开链接已生成
              </span>
              <code>{shareUrl}</code>
              <button
                type="button"
                className="pill-btn small"
                onClick={() => void copyUrl()}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? "已复制" : "复制链接"}
              </button>
            </div>
            <div className="share-action-row">
              <a
                className="ghost-btn"
                href={shareUrl}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={15} /> 打开分享页
              </a>
              <a
                className="pill-btn"
                href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(
                  shareText,
                )}&url=${encodeURIComponent(shareUrl)}`}
                target="_blank"
                rel="noreferrer"
              >
                <Share2 size={15} /> 分享到 X
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
