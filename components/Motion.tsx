"use client";

import {
  MotionConfig,
  motion,
  useReducedMotion,
  type HTMLMotionProps,
} from "motion/react";
import type { ReactNode } from "react";
import {
  DUR,
  EASE_OUT,
  RISE,
  STAGGER_STEP,
  hoverTransition,
  pageTransition,
  riseTransition,
  SPRING,
} from "@/lib/motion";
import { cn } from "@/lib/utils";

type MotionDivProps = HTMLMotionProps<"div">;

export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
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
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: -RISE.sm }}
      transition={reduce ? { duration: 0.2 } : pageTransition}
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

export function StaggerItem({
  children,
  className,
  index = 0,
  step = STAGGER_STEP,
  ...rest
}: MotionDivProps & { children: ReactNode; index?: number; step?: number }) {
  const reduce = useReducedMotion();
  if (reduce) {
    return (
      <motion.div className={className} initial={false} {...rest}>
        {children}
      </motion.div>
    );
  }
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: RISE.md }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ ...riseTransition, delay: Math.min(index, 8) * step }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export function HoverLift({
  children,
  className,
  lift = 2,
  ...rest
}: MotionDivProps & { children: ReactNode; lift?: number }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      whileHover={reduce ? undefined : { y: -lift }}
      whileTap={reduce ? undefined : { scale: 0.995 }}
      transition={hoverTransition}
      {...rest}
    >
      {children}
    </motion.div>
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
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }}
      transition={reduce ? { duration: DUR.press } : SPRING.snappy}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export function Backdrop({
  children,
  className,
  ...rest
}: MotionDivProps & { children: ReactNode }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22, ease: EASE_OUT }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}
