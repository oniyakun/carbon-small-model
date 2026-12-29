"use client";

import { useCallback, useRef, useState } from "react";
import { Brush, Check, ChevronDown, Image as ImageIcon, ImagePlus, LoaderCircle, MessageCircle, Mic, X } from "lucide-react";
import type { DeviceRow, PromptContent, ReplyPreference } from "@/lib/types";
import { preferenceNames, type Attachment } from "@/lib/messages";
import { AnswerImage, AnswerTools } from "./AnswerTools";
import { AnchoredPanel } from "./AnchoredPanel";
import type { PageProps } from "./SecondaryUi";
import { Modal } from "./Ui";

export function AttachmentPreview({ file, remove, disabled }: {
  file?: Attachment; remove: () => void; disabled?: boolean;
}) {
  if (!file?.audioDataUrl && !file?.imageDataUrl) return null;
  return <div className="attachment-preview">
    {file.imageDataUrl && <AnswerImage src={file.imageDataUrl} alt="待发送的图片" />}
    {file.audioDataUrl && <audio src={file.audioDataUrl} controls preload="metadata" aria-label="待发送的语音" />}
    <button className="icon-btn" type="button" disabled={disabled} aria-label="移除附件" title="移除附件" onClick={remove}><X size={16} /></button>
  </div>;
}

export function LockedMessage() {
  return <span className="locked-attachment">图片和语音需在设置中确认已满 18 周岁，受限账号暂不可用。</span>;
}

export function PromptMedia({ message, conceal = false }: { message: PromptContent; conceal?: boolean }) {
  if (message.request_locked) return <LockedMessage />;
  if (message.request_image_url) return <div className="prompt-picture">
    <AnswerImage src={message.request_image_url} alt="提问图片" blur={conceal} />
  </div>;
  if (message.request_audio_url) return <audio className="prompt-voice" aria-label="提问语音"
    controls preload="none" src={message.request_audio_url} />;
  return null;
}

type Tool = "photo" | "draw" | "voice";
export function MediaButtons({ device, act, notify, setFile, disabled, worker = false, remaining }: {
  device: Pick<DeviceRow, "adult" | "restricted">; setFile: (file: Attachment) => void;
  disabled?: boolean; worker?: boolean; remaining?: number;
} & Pick<PageProps, "act" | "notify">) {
  const [tool, setTool] = useState<Tool | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  if (device.restricted) return null;

  function choose(next: Tool) {
    setError("");
    setTool(next);
  }
  async function confirmAge() {
    setConfirming(true);
    try {
      await act("set_adult");
    } catch {
      setError("未能确认年龄，请重试。");
    } finally {
      setConfirming(false);
    }
  }
  const gate = !device.adult || confirming;
  return <>
    <button type="button" className="icon-btn media-control" onClick={() => choose("photo")}
      disabled={disabled} title="添加图片或画一张" aria-label="添加图片或画一张"><ImagePlus size={18} /></button>
    <button type="button" className="icon-btn media-control" onClick={() => choose("voice")}
      disabled={disabled} title="录制语音" aria-label="录制语音"><Mic size={18} /></button>
    <Modal open={!!tool && !disabled} className="media-dialog" wide={tool === "draw" && !gate}
      title={gate ? "确认已满 18 周岁" : tool === "voice" ? "录制语音" : "添加图片"}
      onClose={() => setTool(null)} dismissible={!confirming}>
      {gate ? <>
        <p>图片和语音仅限成年人使用。请勿发送私密影像或暴露个人信息。</p>
        {error && <p role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="ghost-btn" disabled={confirming} onClick={() => setTool(null)}>取消</button>
          <button type="button" className="pill-btn" disabled={confirming} onClick={confirmAge}>
            {confirming && <LoaderCircle size={16} className="spin" />}我已满 18 周岁
          </button>
        </div>
      </> : tool && <>
        {remaining !== undefined && <p className="tool-time">剩余 {Math.ceil(remaining)} 秒，添加后请在倒计时结束前发送。</p>}
        {tool !== "voice" && <div className="sec-mode-pills attachment-tabs" role="group" aria-label="图片来源">
          <button type="button" aria-pressed={tool === "photo"} onClick={() => choose("photo")}><ImageIcon size={15} />选图片</button>
          <button type="button" aria-pressed={tool === "draw"} onClick={() => choose("draw")}><Brush size={15} />画一张</button>
        </div>}
        {error && <p className="attachment-error" role="alert">{error}</p>}
        <AnswerTools mode={tool} project={!worker} notify={(message, type) => {
          if (type === "error") setError(message);
          else notify(message, type);
        }} onSubmit={async file => { setFile(file); setTool(null); }} />
      </>}
    </Modal>
  </>;
}

const icons = { any: MessageCircle, normal: MessageCircle, photo: ImageIcon, voice: Mic, draw: Brush };
export function PreferencePicker({ value, change, disabled }: {
  value: ReplyPreference; change: (mode: ReplyPreference) => void; disabled?: boolean;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const Icon = icons[value];
  return <>
    <button className="preference-trigger" ref={button} type="button" aria-label={"回复偏好，" + preferenceNames[value]}
      aria-expanded={open} disabled={disabled} onClick={() => setOpen(v => !v)} title="希望对方怎么回复？">
      <Icon size={16} /><span>{value === "any" ? "回复偏好" : "想要" + preferenceNames[value]}</span><ChevronDown size={12} />
    </button>
    {open && <AnchoredPanel anchor={button} label="回复偏好" close={close} className="preference-panel">
      <div className="chat-panel-head">希望对方怎么回复？</div>
      {(["any", "normal", "photo", "voice"] as const).map(mode => {
        const OptionIcon = icons[mode];
        return <button type="button" key={mode} aria-pressed={value === mode} onClick={() => {
          change(mode); close(); button.current?.focus({ preventScroll: true });
        }}><OptionIcon size={16} />{preferenceNames[mode]}{value === mode && <Check size={15} />}</button>;
      })}
      <div className="chat-panel-head">只提示这一次，不额外扣算力。</div>
    </AnchoredPanel>}
  </>;
}
