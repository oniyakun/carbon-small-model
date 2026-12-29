"use client";

import {
  MotionConfig,
  motion,
  useReducedMotion,
  type HTMLMotionProps,
} from "motion/react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import {
  DUR,
  EASE_OUT,
  RISE,
  overlayTransition,
  pageTransition,
  riseTransition,
  SPRING,
} from "@/lib/motion";
import { cn } from "@/lib/utils";

type MotionDivProps = HTMLMotionProps<"div">;

export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user" transition={overlayTransition}>{children}</MotionConfig>;
}

export function PageFade({
  children,
  className,
  ...rest
}: MotionDivProps & { children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={cn("motion-page", className)}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: RISE.md }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.1 } }}
      transition={reduce ? { duration: 0 } : pageTransition}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export function RiseIn({
  children,
  className,
  delay = 0,
  distance = RISE.md,
  ...rest
}: MotionDivProps & { children: ReactNode; delay?: number; distance?: number }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: distance }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: distance / 2 }}
      transition={
        reduce ? { duration: 0.18 } : { ...riseTransition, delay }
      }
      {...rest}
    >
      {children}
    </motion.div>
  );
}

// Move only the selection surface. Text, focus outlines and hit targets stay fixed.
export function Selection({ group }: { group: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.span aria-hidden className="selection-surface"
      layoutId={reduce ? undefined : group} transition={SPRING.snappy} />
  );
}

export function Choice({ group, children, ...props }: ComponentPropsWithoutRef<"button"> & { group: string }) {
  return (
    <button {...props} type="button" className={cn("motion-choice", props.className)}>
      {props["aria-pressed"] === true && <Selection group={group} />}
      {children}
    </button>
  );
}

export function PopIn({
  children,
  className,
  ...rest
}: MotionDivProps & { children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: reduce ? 1 : 0.985, transition: { duration: reduce ? 0 : DUR.exit, ease: EASE_OUT } }}
      transition={reduce ? { duration: 0 } : SPRING.snappy}
      {...rest}
    >
      {children}
    </motion.div>
  );
}
