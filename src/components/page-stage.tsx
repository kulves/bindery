import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Check, GripHorizontal, RotateCw, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/store/workspace";
import { extractPageLines, signMetaLines, TEXT_COLORS, TEXT_FILLS, TEXT_FONTS, type HighlightMark, type PagePicture, type PageShape, type ShapeKind, type SignatureStamp, type Stroke, type TextBox, type TextColor, type TextFill, type TextFont, type TextLine } from "@/lib/pdf-text";
import { renderPageImage } from "@/lib/pdf-render";

interface PageStageProps {
  docId: string;
  bytes: Uint8Array;
  page: number;
  fallback?: string;
  textMode: boolean;
  highlightMode: boolean;
  drawMode: boolean;
  handMode: boolean;
  selectMode: boolean;
  signMode: boolean;
  imageMode: boolean;
  shapeMode: boolean;
  cropMode: boolean;
  boxes: TextBox[];
  marks: HighlightMark[];
  strokes: Stroke[];
  stamps: SignatureStamp[];
  pictures: PagePicture[];
  shapes: PageShape[];
  selectedId: string | null;
  selectedMarkId: string | null;
  selectedStampId: string | null;
  selectedPictureId: string | null;
  selectedShapeId: string | null;
  font: TextFont;
  size: number;
  bold: boolean;
  italic: boolean;
  fill: TextFill;
  color: TextColor;
  border: TextColor | "none";
  borderWeight: number;
  penWidth: number;
  shapeKind: ShapeKind;
  shapeWeight: number;
  signature: { kind: "draw" | "type"; paths: Array<Array<{ nx: number; ny: number }>>; text: string; ip: string } | null;
  picture: { mime: PagePicture["mime"]; dataUrl: string; aspect: number } | null;
  onSelect: (id: string | null) => void;
  onAdd: (box: TextBox) => void;
  onPatch: (id: string, patch: Partial<TextBox>) => void;
  onRemove: (id: string) => void;
  onSelectMark: (id: string | null) => void;
  onAddMark: (mark: HighlightMark) => void;
  onPatchMark: (id: string, patch: Partial<HighlightMark>) => void;
  onRemoveMark: (id: string) => void;
  onAddStroke: (stroke: Stroke) => void;
  onSelectStamp: (id: string | null) => void;
  onAddStamp: (stamp: SignatureStamp) => void;
  onPatchStamp: (id: string, patch: Partial<SignatureStamp>) => void;
  onRemoveStamp: (id: string) => void;
  onSelectPicture: (id: string | null) => void;
  onAddPicture: (picture: PagePicture) => void;
  onPatchPicture: (id: string, patch: Partial<PagePicture>) => void;
  onRemovePicture: (id: string) => void;
  onSelectShape: (id: string | null) => void;
  onAddShape: (shape: PageShape) => void;
  onPatchShape: (id: string, patch: Partial<PageShape>) => void;
  onRemoveShape: (id: string) => void;
  onCrop: (rect: { nx: number; ny: number; nw: number; nh: number; angle: number }) => void;
}

type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

type Drag =
  | { kind: "move"; target: "box" | "stamp" | "picture" | "shape"; id: string; ox: number; oy: number; nx: number; ny: number; dragging: boolean }
  | {
      kind: "resize";
      target: "box" | "stamp" | "picture" | "shape";
      id: string;
      handle: Handle;
      ox: number;
      oy: number;
      nx: number;
      ny: number;
      nw: number;
      nh: number;
    };

const HANDLES: Array<{ id: Handle; label: string; className: string }> = [
  { id: "nw", label: "Resize from top left", className: "top-0 left-0 cursor-nwse-resize" },
  { id: "n", label: "Resize from top", className: "top-0 left-1/2 cursor-ns-resize" },
  { id: "ne", label: "Resize from top right", className: "top-0 left-full cursor-nesw-resize" },
  { id: "e", label: "Resize from right", className: "top-1/2 left-full cursor-ew-resize" },
  { id: "se", label: "Resize from bottom right", className: "top-full left-full cursor-nwse-resize" },
  { id: "s", label: "Resize from bottom", className: "top-full left-1/2 cursor-ns-resize" },
  { id: "sw", label: "Resize from bottom left", className: "top-full left-0 cursor-nesw-resize" },
  { id: "w", label: "Resize from left", className: "top-1/2 left-0 cursor-ew-resize" },
];

const MIN_W = 0.06;
const MIN_H = 0.024;

export function PageStage({
  docId,
  bytes,
  page,
  fallback,
  textMode,
  highlightMode,
  drawMode,
  handMode,
  selectMode,
  signMode,
  imageMode,
  shapeMode,
  cropMode,
  boxes,
  marks,
  strokes,
  stamps,
  pictures,
  shapes,
  selectedId,
  selectedMarkId,
  selectedStampId,
  selectedPictureId,
  selectedShapeId,
  font,
  size,
  bold,
  italic,
  fill,
  color,
  border,
  borderWeight,
  penWidth,
  shapeKind,
  shapeWeight,
  signature,
  picture,
  onSelect,
  onAdd,
  onPatch,
  onRemove,
  onSelectMark,
  onAddMark,
  onPatchMark,
  onRemoveMark,
  onAddStroke,
  onSelectStamp,
  onAddStamp,
  onPatchStamp,
  onRemoveStamp,
  onSelectPicture,
  onAddPicture,
  onPatchPicture,
  onRemovePicture,
  onSelectShape,
  onAddShape,
  onPatchShape,
  onRemoveShape,
  onCrop,
}: PageStageProps) {
  const beginGesture = useWorkspace((s) => s.beginGesture);
  const endGesture = useWorkspace((s) => s.endGesture);
  const stageRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState(fallback ?? "");
  const [lines, setLines] = useState<TextLine[]>([]);
  const drag = useRef<Drag | null>(null);
  const sweep = useRef<{ nx: number; ny: number } | null>(null);
  const [draft, setDraft] = useState<{ nx: number; ny: number; nw: number; nh: number; reverse: boolean } | null>(null);
  const [cropFrame, setCropFrame] = useState<{ nx: number; ny: number; nw: number; nh: number; angle: number } | null>(null);
  const cropDrag = useRef<
    | { kind: "rotate" }
    | { kind: "move"; nx: number; ny: number; nw: number; nh: number; angle: number; clientX: number; clientY: number }
    | { kind: "resize"; handle: Handle; nx: number; ny: number; nw: number; nh: number; angle: number; clientX: number; clientY: number }
    | null
  >(null);
  const liveStroke = useRef<Array<{ nx: number; ny: number }>>([]);

  useEffect(() => {
    setCropFrame(null);
    cropDrag.current = null;
  }, [cropMode, page, docId]);
  const [livePoints, setLivePoints] = useState<Array<{ nx: number; ny: number }>>([]);

  useEffect(() => {
    let alive = true;
    setPreview(fallback ?? "");
    void renderPageImage(bytes, page)
      .then((url) => {
        if (alive && url) setPreview(url);
      })
      .catch(() => {
        /* keep fallback */
      });
    return () => {
      alive = false;
    };
  }, [bytes, page, fallback]);

  useEffect(() => {
    if (!highlightMode) {
      setLines([]);
      return;
    }
    let alive = true;
    void extractPageLines(bytes, page).then((next) => {
      if (alive) setLines(next);
    });
    return () => {
      alive = false;
    };
  }, [bytes, page, highlightMode]);

  const pageBoxes = boxes.filter((box) => box.page === page);
  const pageMarks = marks.filter((mark) => mark.page === page);
  const pageStrokes = strokes.filter((stroke) => stroke.page === page);
  const pageStamps = stamps.filter((stamp) => stamp.page === page);
  const pagePictures = pictures.filter((item) => item.page === page);
  const pageShapes = shapes.filter((item) => item.page === page);

  function pointFromEvent(event: { clientX: number; clientY: number }) {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 1 || rect.height < 1) return null;
    return {
      nx: clamp((event.clientX - rect.left) / rect.width, 0, 1),
      ny: clamp((event.clientY - rect.top) / rect.height, 0, 1),
    };
  }

  function placeBox(event: React.MouseEvent<HTMLDivElement>) {
    if (handMode) return;
    if (event.target !== event.currentTarget) return;
    const point = pointFromEvent(event);
    if (!point) return;
    if (signMode) {
      placeStamp(point);
      return;
    }
    if (imageMode) {
      placePicture(point);
      return;
    }
    if (!textMode) return;
    const nh = Math.max(0.1, (size * 3.2) / 792);
    const nw = 0.42;
    const box: TextBox = {
      id: crypto.randomUUID(),
      page,
      nx: Math.min(point.nx, 1 - nw),
      ny: Math.min(point.ny, 1 - nh),
      nw,
      nh,
      text: "",
      size,
      font,
      bold,
      italic,
      fill,
      color,
      border,
      borderWeight,
      replace: false,
    };
    onAdd(box);
  }

  function placeStamp(point: { nx: number; ny: number }) {
    if (!signature) return;
    const nw = 0.36;
    const nh = 0.14;
    onAddStamp({
      id: crypto.randomUUID(),
      page,
      nx: Math.min(point.nx, 1 - nw),
      ny: Math.min(point.ny, 1 - nh),
      nw,
      nh,
      kind: signature.kind,
      paths: signature.paths,
      text: signature.text,
      signedAt: new Date().toISOString(),
      ip: signature.ip,
    });
  }

  function placePicture(point: { nx: number; ny: number }) {
    if (!picture) return;
    const nw = 0.36;
    const nh = Math.min(0.42, nw / Math.max(0.35, picture.aspect));
    onAddPicture({
      id: crypto.randomUUID(),
      page,
      nx: Math.min(point.nx, 1 - nw),
      ny: Math.min(point.ny, 1 - nh),
      nw,
      nh,
      mime: picture.mime,
      dataUrl: picture.dataUrl,
    });
  }

  function highlightLine(line: TextLine) {
    const existing = pageMarks.find(
      (mark) => Math.abs(mark.nx - line.nx) < 0.01 && Math.abs(mark.ny - line.ny) < 0.01,
    );
    if (existing) {
      onSelectMark(existing.id);
      return;
    }
    const padX = 0.006;
    const padY = 0.004;
    onAddMark({
      id: crypto.randomUUID(),
      page,
      nx: clamp(line.nx - padX, 0, 1),
      ny: clamp(line.ny - padY, 0, 1),
      nw: Math.min(1 - Math.max(0, line.nx - padX), line.nw + padX * 2),
      nh: Math.min(1 - Math.max(0, line.ny - padY), Math.max(line.nh + padY * 2, 0.014)),
    });
  }

  function onStagePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (handMode || (!highlightMode && !shapeMode && !cropMode)) return;
    if (event.target !== event.currentTarget) return;
    const point = pointFromEvent(event);
    if (!point) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    sweep.current = point;
    setDraft({ nx: point.nx, ny: point.ny, nw: 0, nh: 0, reverse: false });
    if (shapeMode) onSelectShape(null);
    else onSelectMark(null);
  }

  function onStagePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const active = cropDrag.current;
    if (active && cropFrame) {
      if (active.kind === "rotate") {
        const bounds = stageRef.current?.getBoundingClientRect();
        if (!bounds) return;
        const cx = bounds.left + (cropFrame.nx + cropFrame.nw / 2) * bounds.width;
        const cy = bounds.top + (cropFrame.ny + cropFrame.nh / 2) * bounds.height;
        const angle = (Math.atan2(event.clientX - cx, -(event.clientY - cy)) * 180) / Math.PI;
        setCropFrame({ ...cropFrame, angle });
        return;
      }
      if (active.kind === "move") {
        const bounds = stageRef.current?.getBoundingClientRect();
        if (!bounds || bounds.width < 1 || bounds.height < 1) return;
        const nx = Math.min(1 - active.nw, Math.max(0, active.nx + (event.clientX - active.clientX) / bounds.width));
        const ny = Math.min(1 - active.nh, Math.max(0, active.ny + (event.clientY - active.clientY) / bounds.height));
        setCropFrame({ nx, ny, nw: active.nw, nh: active.nh, angle: active.angle });
        return;
      }
      const bounds = stageRef.current?.getBoundingClientRect();
      if (!bounds || bounds.width < 1 || bounds.height < 1) return;
      const dxPx = event.clientX - active.clientX;
      const dyPx = event.clientY - active.clientY;
      const rad = (active.angle * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const lx = dxPx * cos + dyPx * sin;
      const ly = -dxPx * sin + dyPx * cos;
      const next = resizeBox(
        {
          kind: "resize",
          target: "box",
          id: "crop",
          handle: active.handle,
          ox: 0,
          oy: 0,
          nx: active.nx,
          ny: active.ny,
          nw: active.nw,
          nh: active.nh,
        },
        lx / bounds.width,
        ly / bounds.height,
      );
      setCropFrame({ ...next, angle: active.angle });
      return;
    }
    const origin = sweep.current;
    if (!origin) return;
    const point = pointFromEvent(event);
    if (!point) return;
    const nx = Math.min(origin.nx, point.nx);
    const ny = Math.min(origin.ny, point.ny);
    setDraft({
      nx,
      ny,
      nw: Math.abs(point.nx - origin.nx),
      nh: Math.abs(point.ny - origin.ny),
      reverse: (point.nx - origin.nx) * (point.ny - origin.ny) < 0,
    });
  }

  function onStagePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (cropDrag.current) {
      cropDrag.current = null;
      return;
    }
    const origin = sweep.current;
    sweep.current = null;
    setDraft(null);
    if (!origin) return;
    const point = pointFromEvent(event);
    if (!point) return;
    const nx = Math.min(origin.nx, point.nx);
    const ny = Math.min(origin.ny, point.ny);
    const nw = Math.abs(point.nx - origin.nx);
    const nh = Math.abs(point.ny - origin.ny);
    const reverse = (point.nx - origin.nx) * (point.ny - origin.ny) < 0;
    if (nw < 0.02 && nh < 0.02) return;
    if (cropMode) {
      if (nw < 0.04 || nh < 0.04) return;
      setCropFrame({ nx, ny, nw, nh, angle: 0 });
      return;
    }
    if (shapeMode) {
      onAddShape({
        id: crypto.randomUUID(),
        page,
        kind: shapeKind,
        nx,
        ny,
        nw: Math.max(nw, shapeKind === "line" ? 0.04 : 0.06),
        nh: Math.max(nh, shapeKind === "line" ? 0.012 : 0.04),
        reverse,
        color,
        fill,
        weight: shapeWeight,
      });
      return;
    }
    if (nw < 0.02 || nh < 0.01) return;
    onAddMark({ id: crypto.randomUUID(), page, nx, ny, nw, nh });
  }

  function onDrawPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (handMode || !drawMode) return;
    const point = pointFromEvent(event);
    if (!point) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    liveStroke.current = [point];
    setLivePoints([point]);
  }

  function onDrawPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!drawMode || liveStroke.current.length === 0) return;
    const point = pointFromEvent(event);
    if (!point) return;
    const last = liveStroke.current[liveStroke.current.length - 1];
    if (last && Math.hypot(point.nx - last.nx, point.ny - last.ny) < 0.003) return;
    liveStroke.current = [...liveStroke.current, point];
    setLivePoints(liveStroke.current);
  }

  function onDrawPointerUp() {
    const points = liveStroke.current;
    liveStroke.current = [];
    setLivePoints([]);
    if (points.length === 0) return;
    onAddStroke({ id: crypto.randomUUID(), page, points, width: penWidth });
  }

  function onBoxPointerDown(event: ReactPointerEvent<HTMLDivElement>, box: TextBox) {
    if (handMode) return;
    if (!textMode && !selectMode && (highlightMode || drawMode || shapeMode || signMode || imageMode || cropMode)) return;
    if ((event.target as HTMLElement).closest("[data-handle],[data-move],[data-box-action]")) return;
    if ((event.target as HTMLElement).tagName === "TEXTAREA") return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    beginMove(event, box);
  }

  function beginMove(event: ReactPointerEvent, box: TextBox) {
    beginGesture(docId);
    drag.current = {
      kind: "move",
      target: "box",
      id: box.id,
      ox: event.clientX,
      oy: event.clientY,
      nx: box.nx,
      ny: box.ny,
      dragging: false,
    };
    onSelect(box.id);
  }

  function onMovePointerDown(event: ReactPointerEvent<HTMLButtonElement>, box: TextBox) {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    beginMove(event, box);
    if (drag.current?.kind === "move") drag.current.dragging = true;
  }

  function onHandlePointerDown(event: ReactPointerEvent<HTMLButtonElement>, box: TextBox, handle: Handle) {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    beginGesture(docId);
    drag.current = {
      kind: "resize",
      target: "box",
      id: box.id,
      handle,
      ox: event.clientX,
      oy: event.clientY,
      nx: box.nx,
      ny: box.ny,
      nw: box.nw,
      nh: box.nh,
    };
    onSelect(box.id);
  }

  function onStampPointerDown(event: ReactPointerEvent<HTMLDivElement>, stamp: SignatureStamp) {
    if (handMode || !(signMode || selectMode)) return;
    if ((event.target as HTMLElement).closest("[data-handle],[data-move],[data-box-action]")) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    beginGesture(docId);
    drag.current = {
      kind: "move",
      target: "stamp",
      id: stamp.id,
      ox: event.clientX,
      oy: event.clientY,
      nx: stamp.nx,
      ny: stamp.ny,
      dragging: false,
    };
    onSelectStamp(stamp.id);
  }

  function onStampHandlePointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    stamp: SignatureStamp,
    handle: Handle,
  ) {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    beginGesture(docId);
    drag.current = {
      kind: "resize",
      target: "stamp",
      id: stamp.id,
      handle,
      ox: event.clientX,
      oy: event.clientY,
      nx: stamp.nx,
      ny: stamp.ny,
      nw: stamp.nw,
      nh: stamp.nh,
    };
    onSelectStamp(stamp.id);
  }

  function onPicturePointerDown(event: ReactPointerEvent<HTMLDivElement>, item: PagePicture) {
    if (handMode) return;
    if ((event.target as HTMLElement).closest("[data-handle],[data-move],[data-box-action]")) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    beginGesture(docId);
    drag.current = {
      kind: "move",
      target: "picture",
      id: item.id,
      ox: event.clientX,
      oy: event.clientY,
      nx: item.nx,
      ny: item.ny,
      dragging: false,
    };
    onSelectPicture(item.id);
  }

  function onPictureHandlePointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    item: PagePicture,
    handle: Handle,
  ) {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    beginGesture(docId);
    drag.current = {
      kind: "resize",
      target: "picture",
      id: item.id,
      handle,
      ox: event.clientX,
      oy: event.clientY,
      nx: item.nx,
      ny: item.ny,
      nw: item.nw,
      nh: item.nh,
    };
    onSelectPicture(item.id);
  }

  function onShapePointerDown(event: ReactPointerEvent<HTMLDivElement>, item: PageShape) {
    if (handMode) return;
    if ((event.target as HTMLElement).closest("[data-handle],[data-move],[data-box-action]")) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    beginGesture(docId);
    drag.current = {
      kind: "move",
      target: "shape",
      id: item.id,
      ox: event.clientX,
      oy: event.clientY,
      nx: item.nx,
      ny: item.ny,
      dragging: false,
    };
    onSelectShape(item.id);
  }

  function onShapeHandlePointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    item: PageShape,
    handle: Handle,
  ) {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    beginGesture(docId);
    drag.current = {
      kind: "resize",
      target: "shape",
      id: item.id,
      handle,
      ox: event.clientX,
      oy: event.clientY,
      nx: item.nx,
      ny: item.ny,
      nw: item.nw,
      nh: item.nh,
    };
    onSelectShape(item.id);
  }

  function onDragMove(event: ReactPointerEvent) {
    const active = drag.current;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!active || !rect) return;
    const dx = (event.clientX - active.ox) / rect.width;
    const dy = (event.clientY - active.oy) / rect.height;
    if (active.kind === "move") {
      if (active.target === "stamp") {
        const stamp = pageStamps.find((item) => item.id === active.id);
        if (!stamp) return;
        const pixels = Math.hypot(event.clientX - active.ox, event.clientY - active.oy);
        if (!active.dragging && pixels < 6) return;
        active.dragging = true;
        onPatchStamp(active.id, {
          nx: clamp(active.nx + dx, 0, 1 - stamp.nw),
          ny: clamp(active.ny + dy, 0, 1 - stamp.nh),
        });
        return;
      }
      if (active.target === "picture") {
        const item = pagePictures.find((pic) => pic.id === active.id);
        if (!item) return;
        const pixels = Math.hypot(event.clientX - active.ox, event.clientY - active.oy);
        if (!active.dragging && pixels < 6) return;
        active.dragging = true;
        onPatchPicture(active.id, {
          nx: clamp(active.nx + dx, 0, 1 - item.nw),
          ny: clamp(active.ny + dy, 0, 1 - item.nh),
        });
        return;
      }
      if (active.target === "shape") {
        const item = pageShapes.find((shape) => shape.id === active.id);
        if (!item) return;
        const pixels = Math.hypot(event.clientX - active.ox, event.clientY - active.oy);
        if (!active.dragging && pixels < 6) return;
        active.dragging = true;
        onPatchShape(active.id, {
          nx: clamp(active.nx + dx, 0, 1 - item.nw),
          ny: clamp(active.ny + dy, 0, 1 - item.nh),
        });
        return;
      }
      const box = pageBoxes.find((item) => item.id === active.id);
      if (!box) return;
      const pixels = Math.hypot(event.clientX - active.ox, event.clientY - active.oy);
      if (!active.dragging && pixels < 6) return;
      active.dragging = true;
      onPatch(active.id, {
        nx: clamp(active.nx + dx, 0, 1 - box.nw),
        ny: clamp(active.ny + dy, 0, 1 - box.nh),
      });
      return;
    }
    const next = resizeBox(active, dx, dy);
    if (active.target === "stamp") {
      onPatchStamp(active.id, { nx: next.nx, ny: next.ny, nw: next.nw, nh: next.nh });
      return;
    }
    if (active.target === "picture") {
      onPatchPicture(active.id, { nx: next.nx, ny: next.ny, nw: next.nw, nh: next.nh });
      return;
    }
    if (active.target === "shape") {
      onPatchShape(active.id, { nx: next.nx, ny: next.ny, nw: next.nw, nh: next.nh });
      return;
    }
    onPatch(active.id, { nx: next.nx, ny: next.ny, nw: next.nw, nh: next.nh });
  }

  function onDragUp() {
    drag.current = null;
    endGesture();
  }

  return (
    <div
      ref={stageRef}
      role="img"
      aria-label={`Page ${page + 1}`}
      onClick={placeBox}
      onPointerDown={onStagePointerDown}
      onPointerMove={onStagePointerMove}
      onPointerUp={onStagePointerUp}
      className={cn(
        "relative w-full rounded-md bg-sheet shadow-[var(--shadow-page)]",
        handMode
          ? "cursor-grab"
          : selectMode
            ? "cursor-default"
          : highlightMode || signMode || drawMode || imageMode || shapeMode || cropMode
          ? "cursor-crosshair"
          : textMode
            ? "cursor-text"
            : "cursor-default",
      )}
    >
      {preview ? (
        <img
          src={preview}
          alt=""
          draggable={false}
          className="pointer-events-none block h-auto w-full overflow-hidden rounded-md"
        />
      ) : (
        <div className="page-skeleton aspect-[8.5/11] w-full rounded-md" />
      )}

      {pageMarks.map((mark) => {
        const selected = mark.id === selectedMarkId;
        return (
          <button
            key={mark.id}
            type="button"
            aria-label="Highlight"
            onClick={(event) => {
              event.stopPropagation();
              onSelectMark(mark.id);
            }}
            className={cn(
              "absolute bg-mark/50",
              selected ? "z-10 ring-2 ring-foreground" : "z-0",
            )}
            style={{
              left: `${mark.nx * 100}%`,
              top: `${mark.ny * 100}%`,
              width: `${mark.nw * 100}%`,
              height: `${mark.nh * 100}%`,
            }}
          />
        );
      })}
      {draft && draft.nw > 0 && draft.nh > 0 &&
        (cropMode ? (
          <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
            <div
              className="absolute border-2 border-white"
              style={{
                left: `${draft.nx * 100}%`,
                top: `${draft.ny * 100}%`,
                width: `${draft.nw * 100}%`,
                height: `${draft.nh * 100}%`,
                boxShadow: "0 0 0 9999px rgba(16, 24, 32, 0.55)",
              }}
            />
          </div>
        ) : shapeMode ? (
          <div
            className="pointer-events-none absolute z-10"
            style={{
              left: `${draft.nx * 100}%`,
              top: `${draft.ny * 100}%`,
              width: `${draft.nw * 100}%`,
              height: `${draft.nh * 100}%`,
            }}
          >
            <ShapeGraphic kind={shapeKind} color={color} fill={fill} weight={shapeWeight} reverse={draft.reverse} />
          </div>
        ) : (
          <div
            className="pointer-events-none absolute z-10 bg-mark/40 ring-1 ring-foreground/40"
            style={{
              left: `${draft.nx * 100}%`,
              top: `${draft.ny * 100}%`,
              width: `${draft.nw * 100}%`,
              height: `${draft.nh * 100}%`,
            }}
          />
        ))}

      {cropMode && cropFrame && !draft && (
        <>
          <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
            <div
              className="absolute border-2 border-white"
              style={{
                left: `${cropFrame.nx * 100}%`,
                top: `${cropFrame.ny * 100}%`,
                width: `${cropFrame.nw * 100}%`,
                height: `${cropFrame.nh * 100}%`,
                transform: `rotate(${cropFrame.angle}deg)`,
                transformOrigin: "center",
                boxShadow: "0 0 0 9999px rgba(16, 24, 32, 0.55)",
              }}
            />
          </div>
          <div
            className="absolute z-20"
            style={{
              left: `${cropFrame.nx * 100}%`,
              top: `${cropFrame.ny * 100}%`,
              width: `${cropFrame.nw * 100}%`,
              height: `${cropFrame.nh * 100}%`,
              transform: `rotate(${cropFrame.angle}deg)`,
              transformOrigin: "center",
            }}
          >
            <button
              type="button"
              aria-label="Move crop"
              title="Drag to move"
              onPointerDown={(event) => {
                event.stopPropagation();
                event.preventDefault();
                stageRef.current?.setPointerCapture(event.pointerId);
                cropDrag.current = {
                  kind: "move",
                  nx: cropFrame.nx,
                  ny: cropFrame.ny,
                  nw: cropFrame.nw,
                  nh: cropFrame.nh,
                  angle: cropFrame.angle,
                  clientX: event.clientX,
                  clientY: event.clientY,
                };
              }}
              className="absolute inset-0 cursor-move"
            />
            <button
              type="button"
              aria-label="Rotate crop"
              title="Rotate"
              onPointerDown={(event) => {
                event.stopPropagation();
                event.preventDefault();
                stageRef.current?.setPointerCapture(event.pointerId);
                cropDrag.current = { kind: "rotate" };
              }}
              className="absolute -top-8 left-1/2 flex size-7 -translate-x-1/2 cursor-grab items-center justify-center rounded-full bg-card text-foreground shadow-[var(--shadow-border)]"
            >
              <RotateCw className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label="Apply crop"
              title="Apply crop"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                const frame = cropFrame;
                setCropFrame(null);
                onCrop(frame);
              }}
              className="absolute -top-8 right-0 flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground"
            >
              <Check className="size-3.5" />
            </button>
            {HANDLES.map((handle) => (
              <button
                key={handle.id}
                type="button"
                aria-label={handle.label}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  event.preventDefault();
                  stageRef.current?.setPointerCapture(event.pointerId);
                  cropDrag.current = {
                    kind: "resize",
                    handle: handle.id,
                    nx: cropFrame.nx,
                    ny: cropFrame.ny,
                    nw: cropFrame.nw,
                    nh: cropFrame.nh,
                    angle: cropFrame.angle,
                    clientX: event.clientX,
                    clientY: event.clientY,
                  };
                }}
                className={cn("absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-1 ring-foreground", handle.className)}
              />
            ))}
          </div>
        </>
      )}

      {highlightMode &&
        lines.map((line) => (
            <button
              key={line.id}
              type="button"
              title="Highlight this line"
              onClick={(event) => {
                event.stopPropagation();
                highlightLine(line);
              }}
              className="absolute rounded-xs border border-transparent bg-accent/0 hover:border-accent hover:bg-accent/15"
              style={{
                left: `${line.nx * 100}%`,
                top: `${line.ny * 100}%`,
                width: `${line.nw * 100}%`,
                height: `${line.nh * 100}%`,
                minHeight: "1.1rem",
              }}
            >
              <span className="sr-only">Highlight “{line.str}”</span>
            </button>
          ))}

      <svg
        className={cn(
          "absolute inset-0 size-full text-foreground",
          drawMode ? "z-20 touch-none" : "pointer-events-none",
        )}
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        aria-hidden={!drawMode}
        onPointerDown={onDrawPointerDown}
        onPointerMove={onDrawPointerMove}
        onPointerUp={onDrawPointerUp}
      >
        {pageStrokes.map((stroke) => (
          <path
            key={stroke.id}
            d={pointsToPath(stroke.points)}
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            strokeWidth={Math.max(2, stroke.width)}
          />
        ))}
        {livePoints.length > 0 && (
          <path
            d={pointsToPath(livePoints)}
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            strokeWidth={Math.max(2, penWidth)}
          />
        )}
      </svg>

      {pageShapes.map((item) => {
        const selected = item.id === selectedShapeId;
        return (
          <div
            key={item.id}
            onPointerDown={(event) => onShapePointerDown(event, item)}
            onPointerMove={onDragMove}
            onPointerUp={onDragUp}
            onClick={(event) => event.stopPropagation()}
            className={cn("absolute", selected ? "z-10" : "z-[1]")}
            style={{
              left: `${item.nx * 100}%`,
              top: `${item.ny * 100}%`,
              width: `${item.nw * 100}%`,
              height: `${item.nh * 100}%`,
            }}
          >
            <ShapeGraphic kind={item.kind} color={item.color} fill={item.fill} weight={item.weight} reverse={item.reverse} />
            {selected && (
              <div className="absolute -top-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1">
                <button
                  type="button"
                  data-box-action
                  aria-label="Delete shape"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemoveShape(item.id);
                  }}
                  className="inline-flex size-11 items-center justify-center rounded-sm bg-destructive text-destructive-foreground shadow-[var(--shadow-border)]"
                >
                  <Trash2 className="size-4" />
                </button>
                <button
                  type="button"
                  data-move
                  aria-label="Move shape"
                  title="Drag to move"
                  onPointerDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    beginGesture(docId);
                    drag.current = {
                      kind: "move",
                      target: "shape",
                      id: item.id,
                      ox: event.clientX,
                      oy: event.clientY,
                      nx: item.nx,
                      ny: item.ny,
                      dragging: true,
                    };
                    onSelectShape(item.id);
                  }}
                  onPointerMove={onDragMove}
                  onPointerUp={onDragUp}
                  className="inline-flex size-11 cursor-grab items-center justify-center rounded-sm bg-primary text-primary-foreground shadow-[var(--shadow-border)] touch-none active:cursor-grabbing"
                >
                  <GripHorizontal className="size-4" />
                </button>
                <button
                  type="button"
                  data-box-action
                  aria-label="Done with shape"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelectShape(null);
                  }}
                  className="inline-flex size-11 items-center justify-center rounded-sm bg-ok text-ok-foreground shadow-[var(--shadow-border)]"
                >
                  <Check className="size-4" />
                </button>
              </div>
            )}
            {selected &&
              HANDLES.map((handle) => (
                <button
                  key={handle.id}
                  type="button"
                  data-handle={handle.id}
                  aria-label={handle.label}
                  onPointerDown={(event) => onShapeHandlePointerDown(event, item, handle.id)}
                  onPointerMove={onDragMove}
                  onPointerUp={onDragUp}
                  className={cn(
                    "absolute z-20 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center touch-none",
                    handle.className,
                  )}
                >
                  <span className="block size-3 rounded-xs bg-primary shadow-[var(--shadow-border)] ring-2 ring-card" />
                </button>
              ))}
          </div>
        );
      })}

      {pagePictures.map((item) => {
        const selected = item.id === selectedPictureId;
        return (
          <div
            key={item.id}
            onPointerDown={(event) => onPicturePointerDown(event, item)}
            onPointerMove={onDragMove}
            onPointerUp={onDragUp}
            onClick={(event) => event.stopPropagation()}
            className={cn(
              "absolute bg-card",
              selected ? "z-10 ring-2 ring-foreground" : "ring-1 ring-accent/40",
            )}
            style={{
              left: `${item.nx * 100}%`,
              top: `${item.ny * 100}%`,
              width: `${item.nw * 100}%`,
              height: `${item.nh * 100}%`,
            }}
          >
            <div className="size-full overflow-hidden">
              <img src={item.dataUrl} alt="" draggable={false} className="pointer-events-none size-full object-fill" />
            </div>
            {selected && (
              <div className="absolute -top-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1">
                <button
                  type="button"
                  data-box-action
                  aria-label="Delete image"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemovePicture(item.id);
                  }}
                  className="inline-flex size-11 items-center justify-center rounded-sm bg-destructive text-destructive-foreground shadow-[var(--shadow-border)]"
                >
                  <Trash2 className="size-4" />
                </button>
                <button
                  type="button"
                  data-move
                  aria-label="Move image"
                  title="Drag to move"
                  onPointerDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    beginGesture(docId);
                    drag.current = {
                      kind: "move",
                      target: "picture",
                      id: item.id,
                      ox: event.clientX,
                      oy: event.clientY,
                      nx: item.nx,
                      ny: item.ny,
                      dragging: true,
                    };
                    onSelectPicture(item.id);
                  }}
                  onPointerMove={onDragMove}
                  onPointerUp={onDragUp}
                  className="inline-flex size-11 cursor-grab items-center justify-center rounded-sm bg-primary text-primary-foreground shadow-[var(--shadow-border)] touch-none active:cursor-grabbing"
                >
                  <GripHorizontal className="size-4" />
                </button>
                <button
                  type="button"
                  data-box-action
                  aria-label="Done placing image"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelectPicture(null);
                  }}
                  className="inline-flex size-11 items-center justify-center rounded-sm bg-ok text-ok-foreground shadow-[var(--shadow-border)]"
                >
                  <Check className="size-4" />
                </button>
              </div>
            )}
            {selected &&
              HANDLES.map((handle) => (
                <button
                  key={handle.id}
                  type="button"
                  data-handle={handle.id}
                  aria-label={handle.label}
                  onPointerDown={(event) => onPictureHandlePointerDown(event, item, handle.id)}
                  onPointerMove={onDragMove}
                  onPointerUp={onDragUp}
                  className={cn(
                    "absolute z-20 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center touch-none",
                    handle.className,
                  )}
                >
                  <span className="block size-3 rounded-xs bg-primary shadow-[var(--shadow-border)] ring-2 ring-card" />
                </button>
              ))}
          </div>
        );
      })}

      {pageStamps.map((stamp) => {
        const selected = stamp.id === selectedStampId;
        return (
          <div
            key={stamp.id}
            onPointerDown={(event) => onStampPointerDown(event, stamp)}
            onPointerMove={onDragMove}
            onPointerUp={onDragUp}
            onClick={(event) => event.stopPropagation()}
            className={cn(
              "absolute bg-card/40",
              selected ? "z-10 ring-2 ring-foreground" : "ring-1 ring-accent/40",
            )}
            style={{
              left: `${stamp.nx * 100}%`,
              top: `${stamp.ny * 100}%`,
              width: `${stamp.nw * 100}%`,
              height: `${stamp.nh * 100}%`,
            }}
          >
            <div className="flex size-full flex-col">
              <div className="min-h-0 flex-1">
                {stamp.kind === "type" ? (
                  <p className="flex size-full items-center justify-center px-2 font-display text-lg italic leading-none">
                    {stamp.text}
                  </p>
                ) : (
                  <svg className="size-full text-foreground" viewBox="0 0 1 1" preserveAspectRatio="none">
                    {stamp.paths.map((path, index) => (
                      <path
                        key={index}
                        d={pointsToPath(path)}
                        fill="none"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                        strokeWidth="2"
                      />
                    ))}
                  </svg>
                )}
              </div>
              <div className="px-1 pb-0.5">
                {signMetaLines(stamp).map((line) => (
                  <p key={line} className="truncate text-xs leading-tight text-muted-foreground">
                    {line}
                  </p>
                ))}
              </div>
            </div>
            {selected && (
              <button
                type="button"
                data-move
                aria-label="Move signature"
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  beginGesture(docId);
                  drag.current = {
                    kind: "move",
                    target: "stamp",
                    id: stamp.id,
                    ox: event.clientX,
                    oy: event.clientY,
                    nx: stamp.nx,
                    ny: stamp.ny,
                    dragging: true,
                  };
                  onSelectStamp(stamp.id);
                }}
                onPointerMove={onDragMove}
                onPointerUp={onDragUp}
                className="absolute -top-11 left-1/2 z-30 flex h-11 w-16 -translate-x-1/2 cursor-grab items-center justify-center touch-none active:cursor-grabbing"
              >
                <span className="flex items-center justify-center rounded-sm bg-primary px-2 py-1 text-primary-foreground shadow-[var(--shadow-border)]">
                  <GripHorizontal className="size-4" />
                </span>
              </button>
            )}
            {selected &&
              HANDLES.map((handle) => (
                <button
                  key={handle.id}
                  type="button"
                  data-handle={handle.id}
                  aria-label={handle.label}
                  onPointerDown={(event) => onStampHandlePointerDown(event, stamp, handle.id)}
                  onPointerMove={onDragMove}
                  onPointerUp={onDragUp}
                  className={cn(
                    "absolute z-20 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center touch-none",
                    handle.className,
                  )}
                >
                  <span className="block size-3 rounded-xs bg-primary shadow-[var(--shadow-border)] ring-2 ring-card" />
                </button>
              ))}
          </div>
        );
      })}

      {pageBoxes.map((box) => {
        const selected = box.id === selectedId;
        const borderId = box.border ?? "none";
        return (
          <div
            key={box.id}
            onPointerDown={(event) => onBoxPointerDown(event, box)}
            onPointerMove={onDragMove}
            onPointerUp={onDragUp}
            onClick={(event) => event.stopPropagation()}
            className={cn("absolute box-border", selected && "z-10 ring-2 ring-foreground")}
            style={{
              left: `${box.nx * 100}%`,
              top: `${box.ny * 100}%`,
              width: `${box.nw * 100}%`,
              height: `${box.nh * 100}%`,
              borderStyle: borderId === "none" ? "none" : "solid",
              borderWidth: borderId === "none" ? 0 : Math.max(1, box.borderWeight ?? 1),
              borderColor: borderId === "none" ? "transparent" : TEXT_COLORS[borderId].css,
            }}
          >
            <textarea
              value={box.text}
              autoFocus={selected}
              placeholder="Type here"
              aria-label="Text box"
              onFocus={() => {
                beginGesture(docId);
                onSelect(box.id);
              }}
              onBlur={() => endGesture()}
              onChange={(event) => onPatch(box.id, { text: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Escape") onSelect(null);
                if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "b") {
                  event.preventDefault();
                  onPatch(box.id, { bold: !box.bold });
                }
                if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "i") {
                  event.preventDefault();
                  onPatch(box.id, { italic: !box.italic });
                }
                if ((event.key === "Backspace" || event.key === "Delete") && box.text === "") {
                  event.preventDefault();
                  onRemove(box.id);
                }
              }}
              className={cn(
                "size-full resize-none px-1 py-0.5 outline-none placeholder:text-muted-foreground",
                TEXT_FONTS[box.font ?? "sans"].className,
                box.bold && "font-bold",
                box.italic && "italic",
                !selected && "pointer-events-none",
              )}
              style={{
                fontSize: `${Math.max(1, box.size)}px`,
                lineHeight: 1.15,
                backgroundColor:
                  box.replace && (box.fill ?? "none") === "none"
                    ? "var(--color-sheet)"
                    : TEXT_FILLS[box.fill ?? "none"].css,
                color: TEXT_COLORS[box.color ?? "ink"].css,
              }}
            />
            {selected && (
              <div className="absolute -top-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1">
                <button
                  type="button"
                  data-box-action
                  aria-label="Delete text box"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemove(box.id);
                  }}
                  className="inline-flex size-11 items-center justify-center rounded-sm bg-destructive text-destructive-foreground shadow-[var(--shadow-border)]"
                >
                  <Trash2 className="size-4" />
                </button>
                <button
                  type="button"
                  data-move
                  aria-label="Move text box"
                  title="Drag to move"
                  onPointerDown={(event) => onMovePointerDown(event, box)}
                  onPointerMove={onDragMove}
                  onPointerUp={onDragUp}
                  className="inline-flex size-11 cursor-grab items-center justify-center rounded-sm bg-primary text-primary-foreground shadow-[var(--shadow-border)] touch-none active:cursor-grabbing"
                >
                  <GripHorizontal className="size-4" />
                </button>
                <button
                  type="button"
                  data-box-action
                  aria-label="Done editing"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelect(null);
                  }}
                  className="inline-flex size-11 items-center justify-center rounded-sm bg-ok text-ok-foreground shadow-[var(--shadow-border)]"
                >
                  <Check className="size-4" />
                </button>
              </div>
            )}
            {selected &&
              HANDLES.map((handle) => (
                <button
                  key={handle.id}
                  type="button"
                  data-handle={handle.id}
                  aria-label={handle.label}
                  onPointerDown={(event) => onHandlePointerDown(event, box, handle.id)}
                  onPointerMove={onDragMove}
                  onPointerUp={onDragUp}
                  className={cn(
                    "absolute z-20 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center touch-none",
                    handle.className,
                  )}
                >
                  <span className="block size-3 rounded-xs bg-primary shadow-[var(--shadow-border)] ring-2 ring-card" />
                </button>
              ))}
          </div>
        );
      })}
    </div>
  );
}

function ShapeGraphic({
  kind,
  color,
  fill,
  weight,
  reverse,
}: {
  kind: ShapeKind;
  color: TextColor;
  fill: TextFill;
  weight: number;
  reverse: boolean;
}) {
  const stroke = TEXT_COLORS[color].css;
  const paint = fill === "none" ? "none" : TEXT_FILLS[fill].css;
  const sw = Math.max(1.5, weight);
  if (kind === "line") {
    return (
      <svg className="pointer-events-none size-full overflow-visible" aria-hidden="true">
        <line
          x1="0"
          y1={reverse ? "100%" : "0"}
          x2="100%"
          y2={reverse ? "0" : "100%"}
          stroke={stroke}
          strokeWidth={sw}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }
  if (kind === "ellipse") {
    return (
      <svg className="pointer-events-none size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <ellipse cx="50" cy="50" rx="49" ry="49" fill={paint} stroke={stroke} strokeWidth={sw} vectorEffect="non-scaling-stroke" />
      </svg>
    );
  }
  return (
    <svg className="pointer-events-none size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="98"
        height="98"
        rx={kind === "round" ? 18 : 0}
        ry={kind === "round" ? 18 : 0}
        fill={paint}
        stroke={stroke}
        strokeWidth={sw}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function resizeBox(
  start: Extract<Drag, { kind: "resize" }>,
  dx: number,
  dy: number,
) {
  let nx = start.nx;
  let ny = start.ny;
  let nw = start.nw;
  let nh = start.nh;
  const { handle } = start;

  if (handle.includes("e")) nw = start.nw + dx;
  if (handle.includes("s")) nh = start.nh + dy;
  if (handle.includes("w")) {
    nw = start.nw - dx;
    nx = start.nx + dx;
  }
  if (handle.includes("n")) {
    nh = start.nh - dy;
    ny = start.ny + dy;
  }

  if (nw < MIN_W) {
    if (handle.includes("w")) nx = start.nx + start.nw - MIN_W;
    nw = MIN_W;
  }
  if (nh < MIN_H) {
    if (handle.includes("n")) ny = start.ny + start.nh - MIN_H;
    nh = MIN_H;
  }
  if (nx < 0) {
    nw += nx;
    nx = 0;
  }
  if (ny < 0) {
    nh += ny;
    ny = 0;
  }
  if (nx + nw > 1) nw = 1 - nx;
  if (ny + nh > 1) nh = 1 - ny;
  return {
    nx,
    ny,
    nw: Math.max(MIN_W, nw),
    nh: Math.max(MIN_H, nh),
  };
}

function pointsToPath(points: Array<{ nx: number; ny: number }>) {
  if (points.length === 0) return "";
  if (points.length === 1 && points[0]) {
    return `M ${points[0].nx} ${points[0].ny} L ${points[0].nx + 0.0008} ${points[0].ny}`;
  }
  return points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.nx} ${point.ny}`).join(" ");
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}
