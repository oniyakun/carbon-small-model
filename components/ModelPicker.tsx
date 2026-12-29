"use client";

import { useCallback, useRef, useState } from "react";
import { Check, ChevronDown, Dices, Heart, Shuffle } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { PRICES } from "@/lib/config";
import { SPRING } from "@/lib/motion";
import type { FavoriteModel } from "@/lib/types";
import { AnchoredPanel } from "./AnchoredPanel";

export function ModelPicker({ models, recipient, choose, randomPrompt }: {
  models: FavoriteModel[];
  recipient?: string;
  choose: (id?: string) => void;
  randomPrompt: () => void;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const reduce = useReducedMotion();
  const selected = models.find(model => model.id === recipient);
  const label = recipient ? selected?.name || "暂不可用" : "随机匹配";
  const close = useCallback(() => { setOpen(false); setQuery(""); }, []);
  const filtered = models.filter(model => model.name.toLowerCase().includes(query.trim().toLowerCase()));

  function select(id?: string) {
    close();
    anchor.current?.focus({ preventScroll: true });
    choose(id);
  }

  return <>
    <button type="button" ref={anchor} className="model-trigger" data-direct={!!recipient}
      title={`选择小模型 · ${label}`} aria-label={`选择小模型，当前${label}`} aria-expanded={open}
      onClick={() => open ? close() : setOpen(true)}>
      <motion.span key={recipient ?? "random"} className="model-choice"
        initial={reduce ? false : { opacity: .2, y: 3 }} animate={{ opacity: 1, y: 0 }} transition={SPRING.snappy}>
        {recipient ? <Heart size={15} fill="currentColor" /> : <Shuffle size={16} />}
        <span className="truncate">{label}</span>
      </motion.span>
      <ChevronDown size={12} />
    </button>
    {open && <AnchoredPanel anchor={anchor} close={close} align="end" label="选择小模型" className="model-panel">
      <button type="button" aria-pressed={!recipient} onClick={() => select()}>
        <Shuffle size={16} />随机匹配{!recipient && <Check size={16} />}
      </button>
      <div className="model-list-title">喜欢的小模型{models.length > 0 && <span>{models.length}</span>}</div>
      {models.length > 6 && <input aria-label="搜索喜欢的小模型" placeholder="搜索昵称" value={query}
        onChange={event => setQuery(event.target.value)} className="input model-search" />}
      {models.length === 0 ? <p className="model-empty">
        点回答旁的爱心，花 {PRICES.favoriteModel} 算力添加一位小模型。下次就能直接找 Ta 聊啦。
      </p> : filtered.length === 0 ? <p className="model-empty">没找到这个昵称</p> :
        filtered.map(model => (
          <button type="button" key={model.id} title={model.name} aria-pressed={model.id === recipient}
            disabled={!model.available} onClick={() => select(model.id)}>
            <Heart size={15} fill="currentColor" />
            <span className="truncate">{model.name}</span>
            {!model.available ? <small>暂停接收</small> : model.id === recipient && <Check size={16} />}
          </button>
        ))}
      <div className="model-extras">
        <button type="button" onClick={() => { close(); randomPrompt(); }}><Dices size={16} />随机来一题</button>
      </div>
    </AnchoredPanel>}
  </>;
}
