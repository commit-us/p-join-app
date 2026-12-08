"use client";

import { useCallback, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./Popover.module.css";

const oppositeSide = { top: "bottom", bottom: "top", left: "right", right: "left" };
const viewportPadding = 8;

function alignToAnchor(start, end, size, align) {
  if (align === "end") return end - size;
  if (align === "center") return (start + end - size) / 2;
  return start;
}

function positionPanel(panel, anchor, placement, align, gap) {
  const viewport = panel.ownerDocument.documentElement;
  const viewportWidth = viewport.clientWidth;
  const viewportHeight = viewport.clientHeight;
  const box = anchor.getBoundingClientRect();
  const { scrollTop, scrollLeft } = panel;
  panel.style.maxWidth = `${Math.max(0, viewportWidth - viewportPadding * 2)}px`;
  panel.style.maxHeight = `${Math.max(0, viewportHeight - viewportPadding * 2)}px`;
  const naturalSize = panel.getBoundingClientRect();
  const available = {
    top: box.top - gap - viewportPadding,
    right: viewportWidth - box.right - gap - viewportPadding,
    bottom: viewportHeight - box.bottom - gap - viewportPadding,
    left: box.left - gap - viewportPadding,
  };
  const horizontal = placement === "left" || placement === "right";
  const needed = horizontal ? naturalSize.width : naturalSize.height;
  const opposite = oppositeSide[placement];
  const side = available[placement] < needed && available[opposite] > available[placement]
    ? opposite
    : placement;

  if (horizontal) {
    panel.style.maxWidth = `${Math.max(0, available[side])}px`;
  } else {
    panel.style.maxHeight = `${Math.max(0, available[side])}px`;
  }

  const { width, height } = panel.getBoundingClientRect();
  let left = alignToAnchor(box.left, box.right, width, align);
  let top = alignToAnchor(box.top, box.bottom, height, align);

  if (side === "left") left = box.left - gap - width;
  if (side === "right") left = box.right + gap;
  if (side === "top") top = box.top - gap - height;
  if (side === "bottom") top = box.bottom + gap;

  panel.style.left = `${Math.max(viewportPadding, Math.min(left, viewportWidth - width - viewportPadding))}px`;
  panel.style.top = `${Math.max(viewportPadding, Math.min(top, viewportHeight - height - viewportPadding))}px`;

  if (panel.scrollTop !== scrollTop) panel.scrollTop = scrollTop;
  if (panel.scrollLeft !== scrollLeft) panel.scrollLeft = scrollLeft;
}

function OpenPopover({
  onOpenChange,
  anchorRef,
  mode = "anchor",
  placement = "bottom",
  align = "start",
  gap = 8,
  className,
  children,
  ...panelProps
}) {
  const panelRef = useRef(null);
  const skipFocusRestore = useRef(false);
  const closeFromEffect = useEffectEvent(() => onOpenChange(false));

  useLayoutEffect(() => {
    if (mode !== "anchor") return;
    const panel = panelRef.current;
    const anchor = anchorRef?.current;
    if (!anchor?.isConnected) {
      closeFromEffect();
      return;
    }

    const view = panel.ownerDocument.defaultView;
    let frame = null;
    let observing = true;

    function reposition() {
      frame = null;
      if (anchor.isConnected) positionPanel(panel, anchor, placement, align, gap);
    }

    function schedulePosition() {
      if (frame === null) frame = view.requestAnimationFrame(reposition);
    }

    function handleScroll(event) {
      if (event.target === view || event.target.contains?.(anchor)) schedulePosition();
    }

    reposition();
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      if (!observing || (entry.isIntersecting && entry.intersectionRatio > 0)) return;
      skipFocusRestore.current = true;
      closeFromEffect();
    });
    const sizeObserver = new ResizeObserver(schedulePosition);
    visibilityObserver.observe(anchor);
    sizeObserver.observe(anchor);
    sizeObserver.observe(panel);
    view.addEventListener("scroll", handleScroll, true);
    view.addEventListener("resize", schedulePosition);

    return () => {
      observing = false;
      visibilityObserver.disconnect();
      sizeObserver.disconnect();
      view.removeEventListener("scroll", handleScroll, true);
      view.removeEventListener("resize", schedulePosition);
      if (frame !== null) view.cancelAnimationFrame(frame);
    };
  }, [anchorRef, placement, align, gap, mode]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const anchor = anchorRef?.current;
    const doc = panel.ownerDocument;
    panel.focus({ preventScroll: true });

    function handleOutsidePointer(event) {
      if (panel.contains(event.target) || anchor?.contains(event.target)) return;
      skipFocusRestore.current = true;
      closeFromEffect();
    }

    function handleEscape(event) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (!panel.contains(doc.activeElement) && doc.activeElement !== anchor) return;

      event.preventDefault();
      closeFromEffect();
    }

    if (mode === "anchor") doc.addEventListener("pointerdown", handleOutsidePointer, true);
    doc.addEventListener("keydown", handleEscape);

    return () => {
      doc.removeEventListener("pointerdown", handleOutsidePointer, true);
      doc.removeEventListener("keydown", handleEscape);
      if (!skipFocusRestore.current && anchor?.isConnected && panel.contains(doc.activeElement)) {
        anchor.focus({ preventScroll: true });
      }
    };
  }, [anchorRef, mode]);

  return (
    <div
      role="dialog"
      tabIndex={-1}
      {...panelProps}
      ref={panelRef}
      className={[styles.popover, mode === "viewport" && styles.viewport, className].filter(Boolean).join(" ")}
    >
      {children}
    </div>
  );
}

// 호출 버튼에 aria-expanded와 aria-controls를, 패널에 접근 가능한 이름을 지정합니다.
export default function Popover({ open, ...props }) {
  const [portalTarget, setPortalTarget] = useState(null);
  const locatePortal = useCallback((node) => {
    if (node) setPortalTarget(node.closest("dialog") ?? node.ownerDocument.body);
  }, []);

  return (
    <>
      <span ref={locatePortal} hidden />
      {open && portalTarget && createPortal(<OpenPopover key={props.mode ?? "anchor"} {...props} />, portalTarget)}
    </>
  );
}
