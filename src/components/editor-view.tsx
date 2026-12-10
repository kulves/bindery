import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type UIEvent as ReactUIEvent } from "react";
import {
  Bold,
  ChevronDown,
  ChevronUp,
  Circle,
  Crop,
  FilePlus,
  Hand,
  Highlighter,
  ImageIcon,
  Italic,
  Minus,
  MousePointer2,
  PenTool,
  RotateCw,
  Shapes,
  Square,
  Stamp,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropZone } from "@/components/drop-zone";
import { PageStage } from "@/components/page-stage";
import { addBlank, addSample, addTemplate, rehydrate } from "@/lib/add-pdfs";
import {
  cropPage,
  downloadBlob,
  downloadBytes,
  getPageCount,
  insertBlankPage,
  removePages,
  reorderPages,
  rotatePage,
  safeFilename,
} from "@/lib/pdf";
import { applyHighlights, applyPictures, applyShapes, applySignatures, applyStrokes, applyTextBoxes, fetchPublicIp, formatSignTime, readPageImage, TEXT_COLORS, TEXT_FILLS, TEXT_FONTS, type ShapeKind, type TextBox, type TextColor, type TextFill, type TextFont } from "@/lib/pdf-text";
import { renderPagePng } from "@/lib/pdf-render";
import { cn } from "@/lib/utils";
import { useActiveDoc, useWorkspace } from "@/store/workspace";

const ZOOM_MIN = 0.04;
const ZOOM_MAX = 7;

function stepZoom(value: number, dir: -1 | 1) {
  const next = dir > 0 ? value * 1.25 : value / 1.25;
  const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
  if (Math.abs(clamped - 1) < 0.05) return 1;
  return Math.round(clamped * 100) / 100;
}

const SHAPE_KINDS: Array<{ id: ShapeKind; label: string }> = [
  { id: "rect", label: "Rectangle" },
  { id: "round", label: "Rounded" },
  { id: "ellipse", label: "Ellipse" },
  { id: "line", label: "Line" },
];

const SHAPE_WEIGHTS = [
  { id: "fine", label: "Fine", width: 1.5 },
  { id: "medium", label: "Medium", width: 2.5 },
  { id: "heavy", label: "Heavy", width: 4 },
] as const;

const PEN = [
  { id: "fine", label: "Fine", width: 1.8 },
  { id: "medium", label: "Medium", width: 3.2 },
  { id: "heavy", label: "Heavy", width: 6 },
] as const;

export function EditorView() {
  const docs = useWorkspace((s) => s.docs);
  const doc = useActiveDoc();
  const outputName = useWorkspace((s) => s.outputName);
  const busy = useWorkspace((s) => s.busy);
  const textBoxes = useWorkspace((s) => s.textBoxes);
  const highlights = useWorkspace((s) => s.highlights);
  const strokes = useWorkspace((s) => s.strokes);
  const stamps = useWorkspace((s) => s.stamps);
  const pictures = useWorkspace((s) => s.pictures);
  const shapes = useWorkspace((s) => s.shapes);
  const setActive = useWorkspace((s) => s.setActive);
  const setOutputName = useWorkspace((s) => s.setOutputName);
  const setBusy = useWorkspace((s) => s.setBusy);
  const replaceDoc = useWorkspace((s) => s.replaceDoc);
  const addTextBox = useWorkspace((s) => s.addTextBox);
  const patchTextBox = useWorkspace((s) => s.patchTextBox);
  const removeTextBox = useWorkspace((s) => s.removeTextBox);
  const clearTextBoxes = useWorkspace((s) => s.clearTextBoxes);
  const addHighlight = useWorkspace((s) => s.addHighlight);
  const patchHighlight = useWorkspace((s) => s.patchHighlight);
  const removeHighlight = useWorkspace((s) => s.removeHighlight);
  const clearHighlights = useWorkspace((s) => s.clearHighlights);
  const addStroke = useWorkspace((s) => s.addStroke);
  const undoStroke = useWorkspace((s) => s.undoStroke);
  const clearStrokes = useWorkspace((s) => s.clearStrokes);
  const addStamp = useWorkspace((s) => s.addStamp);
  const patchStamp = useWorkspace((s) => s.patchStamp);
  const removeStamp = useWorkspace((s) => s.removeStamp);
  const clearStamps = useWorkspace((s) => s.clearStamps);
  const addPicture = useWorkspace((s) => s.addPicture);
  const patchPicture = useWorkspace((s) => s.patchPicture);
  const removePicture = useWorkspace((s) => s.removePicture);
  const clearPictures = useWorkspace((s) => s.clearPictures);
  const addShape = useWorkspace((s) => s.addShape);
  const patchShape = useWorkspace((s) => s.patchShape);
  const removeShape = useWorkspace((s) => s.removeShape);
  const clearShapes = useWorkspace((s) => s.clearShapes);
  const undo = useWorkspace((s) => s.undo);
  const redo = useWorkspace((s) => s.redo);
  const beginGesture = useWorkspace((s) => s.beginGesture);
  const [focus, setFocus] = useState(0);
  const [textMode, setTextMode] = useState(false);
  const [highlightMode, setHighlightMode] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  const [signMode, setSignMode] = useState(false);
  const [imageMode, setImageMode] = useState(false);
  const [shapeMode, setShapeMode] = useState(false);
  const [cropMode, setCropMode] = useState(false);
  const [shapeKind, setShapeKind] = useState<ShapeKind>("rect");
  const [shapeWeight, setShapeWeight] = useState(2.5);
  const [handMode, setHandMode] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedMarkId, setSelectedMarkId] = useState<string | null>(null);
  const [font, setFont] = useState<TextFont>("sans");
  const [size, setSize] = useState(14);
  const [bold, setBold] = useState(false);
  const [italic, setItalic] = useState(false);
  const [fill, setFill] = useState<TextFill>("none");
  const [color, setColor] = useState<TextColor>("ink");
  const [border, setBorder] = useState<TextColor | "none">("none");
  const [borderWeight, setBorderWeight] = useState(1);
  const [imageQuality, setImageQuality] = useState<"standard" | "highest">("standard");
  const [penWidth, setPenWidth] = useState(3.2);
  const [zoom, setZoom] = useState(1);
  const [signPaths, setSignPaths] = useState<Array<Array<{ nx: number; ny: number }>>>([]);
  const [signName, setSignName] = useState("");
  const [selectedStampId, setSelectedStampId] = useState<string | null>(null);
  const [selectedPictureId, setSelectedPictureId] = useState<string | null>(null);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [pendingPicture, setPendingPicture] = useState<{
    mime: "image/png" | "image/jpeg";
    dataUrl: string;
    aspect: number;
  } | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const panDrag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const scrollFocus = useRef({ fx: 0.5, fy: 0.5, ax: 0.5, ay: 0.5 });
  const [signerIp, setSignerIp] = useState("");
  const [ipStatus, setIpStatus] = useState<"idle" | "loading" | "ready" | "missing">("idle");

  useEffect(() => {
    if (!signMode) return;
    let alive = true;
    setIpStatus("loading");
    void fetchPublicIp().then((ip) => {
      if (!alive) return;
      setSignerIp(ip);
      setIpStatus(ip ? "ready" : "missing");
    });
    return () => {
      alive = false;
    };
  }, [signMode]);

  useEffect(() => {
    if (!doc) return;
    const docId = doc.id;
    const pageCount = doc.pageCount;

    function isTyping(target: EventTarget | null) {
      const el = target as HTMLElement | null;
      if (!el) return false;
      return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable;
    }

    function stepPage(dir: -1 | 1) {
      setFocus((value) => Math.min(pageCount - 1, Math.max(0, value + dir)));
      setSelectedId(null);
      setSelectedMarkId(null);
      setSelectedStampId(null);
      setSelectedPictureId(null);
      setSelectedShapeId(null);
    }

    function nudge(dx: number, dy: number) {
      const state = useWorkspace.getState();
      const clampPos = (value: number, span: number) => Math.min(Math.max(0, value), Math.max(0, 1 - span));
      if (selectedPictureId) {
        const item = (state.pictures[docId] ?? []).find((pic) => pic.id === selectedPictureId);
        if (!item) return;
        beginGesture(docId);
        patchPicture(docId, item.id, { nx: clampPos(item.nx + dx, item.nw), ny: clampPos(item.ny + dy, item.nh) });
        return;
      }
      if (selectedStampId) {
        const item = (state.stamps[docId] ?? []).find((stamp) => stamp.id === selectedStampId);
        if (!item) return;
        beginGesture(docId);
        patchStamp(docId, item.id, { nx: clampPos(item.nx + dx, item.nw), ny: clampPos(item.ny + dy, item.nh) });
        return;
      }
      if (selectedMarkId) {
        const item = (state.highlights[docId] ?? []).find((mark) => mark.id === selectedMarkId);
        if (!item) return;
        beginGesture(docId);
        patchHighlight(docId, item.id, { nx: clampPos(item.nx + dx, item.nw), ny: clampPos(item.ny + dy, item.nh) });
        return;
      }
      if (selectedShapeId) {
        const item = (state.shapes[docId] ?? []).find((shape) => shape.id === selectedShapeId);
        if (!item) return;
        beginGesture(docId);
        patchShape(docId, item.id, { nx: clampPos(item.nx + dx, item.nw), ny: clampPos(item.ny + dy, item.nh) });
        return;
      }
      if (selectedId) {
        const item = (state.textBoxes[docId] ?? []).find((box) => box.id === selectedId);
        if (!item) return;
        beginGesture(docId);
        patchTextBox(docId, item.id, { nx: clampPos(item.nx + dx, item.nw), ny: clampPos(item.ny + dy, item.nh) });
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      const meta = event.metaKey || event.ctrlKey;
      const key = event.key;
      if (meta && key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo(docId);
        else undo(docId);
        return;
      }
      if (meta && key.toLowerCase() === "y") {
        event.preventDefault();
        redo(docId);
        return;
      }
      if (isTyping(event.target)) return;

      if (key === "Escape") {
        setSelectedId(null);
        setSelectedMarkId(null);
        setSelectedStampId(null);
        setSelectedPictureId(null);
        setSelectedShapeId(null);
        return;
      }

      const selectedSomething = Boolean(
        selectedId || selectedPictureId || selectedStampId || selectedMarkId || selectedShapeId,
      );
      if (!selectedSomething && (key === "PageUp" || key === "ArrowUp" || key === "ArrowLeft")) {
        event.preventDefault();
        stepPage(-1);
        return;
      }
      if (!selectedSomething && (key === "PageDown" || key === "ArrowDown" || key === "ArrowRight")) {
        event.preventDefault();
        stepPage(1);
        return;
      }
      if (selectedSomething && (key === "PageUp" || key === "PageDown")) {
        event.preventDefault();
        stepPage(key === "PageUp" ? -1 : 1);
        return;
      }

      if (key === "Delete" || key === "Backspace") {
        event.preventDefault();
        useWorkspace.getState().endGesture();
        if (selectedPictureId) {
          removePicture(docId, selectedPictureId);
          setSelectedPictureId(null);
        } else if (selectedStampId) {
          removeStamp(docId, selectedStampId);
          setSelectedStampId(null);
        } else if (selectedMarkId) {
          removeHighlight(docId, selectedMarkId);
          setSelectedMarkId(null);
        } else if (selectedShapeId) {
          removeShape(docId, selectedShapeId);
          setSelectedShapeId(null);
        } else if (selectedId) {
          removeTextBox(docId, selectedId);
          setSelectedId(null);
        }
        return;
      }

      if (selectedSomething && (key === "ArrowLeft" || key === "ArrowRight" || key === "ArrowUp" || key === "ArrowDown")) {
        event.preventDefault();
        const step = event.shiftKey ? 0.02 : 0.006;
        const dx = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
        const dy = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
        nudge(dx, dy);
        return;
      }

      if (key === "+" || key === "=") {
        event.preventDefault();
        setZoom((value) => stepZoom(value, 1));
      } else if (key === "-" || key === "_") {
        event.preventDefault();
        setZoom((value) => stepZoom(value, -1));
      }
    }

    function onKeyUp(event: KeyboardEvent) {
      if (event.key.startsWith("Arrow")) useWorkspace.getState().endGesture();
    }

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [
    doc,
    beginGesture,
    redo,
    undo,
    selectedId,
    selectedPictureId,
    selectedStampId,
    selectedMarkId,
    selectedShapeId,
    patchPicture,
    patchStamp,
    patchHighlight,
    patchTextBox,
    patchShape,
    removePicture,
    removeStamp,
    removeHighlight,
    removeTextBox,
    removeShape,
  ]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const { fx, fy, ax, ay } = scrollFocus.current;
    const frame = requestAnimationFrame(() => {
      el.scrollLeft = fx * el.scrollWidth - el.clientWidth * ax;
      el.scrollTop = fy * el.scrollHeight - el.clientHeight * ay;
    });
    return () => cancelAnimationFrame(frame);
  }, [zoom]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    function onWheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const relX = event.clientX - rect.left;
      const relY = event.clientY - rect.top;
      if (el.scrollWidth > 0 && el.scrollHeight > 0 && el.clientWidth > 0 && el.clientHeight > 0) {
        scrollFocus.current = {
          fx: (el.scrollLeft + relX) / el.scrollWidth,
          fy: (el.scrollTop + relY) / el.scrollHeight,
          ax: relX / el.clientWidth,
          ay: relY / el.clientHeight,
        };
      }
      const dir = event.deltaY < 0 ? 1 : -1;
      setZoom((value) => stepZoom(value, dir));
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [doc?.id]);

  if (docs.length === 0) {
    return (
      <div className="stagger-in mx-auto flex w-full max-w-3xl flex-col gap-4">
        <DropZone
          multiple={false}
          title="Drop a PDF to edit"
          hint="Add text, highlight, draw shapes, sign, place images, rotate, and reorder pages. Files never leave this device."
        />
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={() => void addBlank()}>
            Start with a blank page
          </Button>
          <Button variant="outline" onClick={() => void addTemplate("registration")}>
            Registration form
          </Button>
          <Button variant="outline" onClick={() => void addTemplate("invoice")}>
            Invoice
          </Button>
          <Button variant="outline" onClick={() => void addTemplate("letter")}>
            Letter
          </Button>
          <Button variant="outline" onClick={() => void addSample("report")}>
            Try a 6-page sample
          </Button>
        </div>
      </div>
    );
  }

  if (!doc) return null;
  const page = Math.min(focus, Math.max(0, doc.pageCount - 1));
  const boxes = textBoxes[doc.id] ?? [];
  const marks = highlights[doc.id] ?? [];
  const ink = strokes[doc.id] ?? [];
  const signs = stamps[doc.id] ?? [];
  const pics = pictures[doc.id] ?? [];
  const drawn = shapes[doc.id] ?? [];
  const selectedShape = drawn.find((shape) => shape.id === selectedShapeId) ?? null;
  const selected = boxes.find((box) => box.id === selectedId) ?? null;
  const selectedMark = marks.find((mark) => mark.id === selectedMarkId) ?? null;
  const selectedStamp = signs.find((stamp) => stamp.id === selectedStampId) ?? null;
  const signature = signName.trim()
    ? { kind: "type" as const, paths: [] as Array<Array<{ nx: number; ny: number }>>, text: signName.trim(), ip: signerIp }
    : signPaths.length > 0
      ? { kind: "draw" as const, paths: signPaths, text: "", ip: signerIp }
      : null;

  async function flatten(bytes: Uint8Array) {
    const state = useWorkspace.getState();
    const currentBoxes = state.textBoxes[doc.id] ?? [];
    const currentMarks = state.highlights[doc.id] ?? [];
    const currentInk = state.strokes[doc.id] ?? [];
    const currentStamps = state.stamps[doc.id] ?? [];
    const currentPics = state.pictures[doc.id] ?? [];
    const currentShapes = state.shapes[doc.id] ?? [];
    let next = bytes;
    if (currentMarks.length) next = await applyHighlights(next, currentMarks);
    if (currentShapes.length) next = await applyShapes(next, currentShapes);
    if (currentPics.length) next = await applyPictures(next, currentPics);
    if (currentInk.length) next = await applyStrokes(next, currentInk);
    if (currentStamps.length) next = await applySignatures(next, currentStamps);
    if (currentBoxes.length) next = await applyTextBoxes(next, currentBoxes);
    return next;
  }

  async function bake(bytes: Uint8Array) {
    const state = useWorkspace.getState();
    const currentBoxes = state.textBoxes[doc.id] ?? [];
    const currentMarks = state.highlights[doc.id] ?? [];
    const currentInk = state.strokes[doc.id] ?? [];
    const currentStamps = state.stamps[doc.id] ?? [];
    const currentPics = state.pictures[doc.id] ?? [];
    const currentShapes = state.shapes[doc.id] ?? [];
    const next = await flatten(bytes);
    if (currentMarks.length) clearHighlights(doc.id);
    if (currentShapes.length) clearShapes(doc.id);
    if (currentPics.length) clearPictures(doc.id);
    if (currentInk.length) clearStrokes(doc.id);
    if (currentStamps.length) clearStamps(doc.id);
    if (currentBoxes.length) clearTextBoxes(doc.id);
    setSelectedId(null);
    setSelectedMarkId(null);
    setSelectedStampId(null);
    setSelectedPictureId(null);
    setSelectedShapeId(null);
    return next;
  }

  async function commit(label: string, nextBytes: Promise<Uint8Array>, nextFocus = page) {
    setBusy(true, label);
    try {
      const bytes = await nextBytes;
      const pageCount = await getPageCount(bytes);
      replaceDoc(doc.id, {
        bytes,
        pageCount,
        thumbs: Array.from({ length: pageCount }),
        rendering: true,
      });
      rehydrate({ ...doc, bytes, pageCount, thumbs: Array.from({ length: pageCount }), rendering: true });
      setFocus(Math.min(nextFocus, pageCount - 1));
    } catch (err) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : "Couldn’t edit that page.");
    } finally {
      setBusy(false);
    }
  }

  async function mutate(label: string, op: (bytes: Uint8Array) => Promise<Uint8Array>, nextFocus = page) {
    await commit(label, bake(doc.bytes).then(op), nextFocus);
  }

  function move(dir: -1 | 1) {
    const next = page + dir;
    if (next < 0 || next >= doc.pageCount) return;
    const order = Array.from({ length: doc.pageCount }, (_, i) => i);
    const [item] = order.splice(page, 1);
    order.splice(next, 0, item);
    void mutate("Reordering…", (bytes) => reorderPages(bytes, order), next);
  }

  async function onSave() {
    setBusy(true, "Saving…");
    try {
      const bytes = await bake(doc.bytes);
      if (bytes !== doc.bytes) {
        const pageCount = await getPageCount(bytes);
        replaceDoc(doc.id, {
          bytes,
          pageCount,
          thumbs: Array.from({ length: pageCount }),
          rendering: true,
        });
        rehydrate({ ...doc, bytes, pageCount, thumbs: Array.from({ length: pageCount }), rendering: true });
      }
      const name = safeFilename(outputName || `${doc.name}-edited`) + ".pdf";
      downloadBytes(bytes, name);
      toast.success(`Saved ${name}`);
    } catch (err) {
      console.error(err);
      toast.error("Couldn’t save that PDF.");
    } finally {
      setBusy(false);
    }
  }

  async function onSaveImage() {
    setBusy(true, imageQuality === "highest" ? "Saving highest image…" : "Saving image…");
    try {
      const bytes = await flatten(doc.bytes);
      const scale = imageQuality === "highest" ? 6 : 2;
      const blob = await renderPagePng(bytes, page, scale);
      const name = `${safeFilename(outputName || doc.name)}-page-${page + 1}.png`;
      downloadBlob(blob, name);
      toast.success(imageQuality === "highest" ? `Saved ${name} at highest resolution` : `Saved ${name}`);
    } catch (err) {
      console.error(err);
      toast.error("Couldn’t save that image.");
    } finally {
      setBusy(false);
    }
  }

  function onAddBox(box: TextBox) {
    addTextBox(doc.id, box);
    setSelectedId(box.id);
  }

  function onPanDown(event: ReactPointerEvent<HTMLElement>) {
    if (!handMode) return;
    const target = event.target as HTMLElement;
    if (target.closest("button, textarea, input, a")) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    panDrag.current = {
      x: event.clientX,
      y: event.clientY,
      left: event.currentTarget.scrollLeft,
      top: event.currentTarget.scrollTop,
    };
  }

  function onPanMove(event: ReactPointerEvent<HTMLElement>) {
    const drag = panDrag.current;
    if (!drag) return;
    event.currentTarget.scrollLeft = drag.left - (event.clientX - drag.x);
    event.currentTarget.scrollTop = drag.top - (event.clientY - drag.y);
  }

  function onPanUp() {
    panDrag.current = null;
  }

  function onStageScroll(event: ReactUIEvent<HTMLElement>) {
    const el = event.currentTarget;
    if (el.scrollWidth === 0 || el.scrollHeight === 0) return;
    scrollFocus.current = {
      fx: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      fy: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
      ax: 0.5,
      ay: 0.5,
    };
  }

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[90rem] flex-1 flex-col">
      <header className="flex shrink-0 flex-col gap-1 bg-background pb-1">
        <div className="flex flex-wrap items-center gap-0.5 rounded-lg bg-card px-1 py-0.5 shadow-[var(--shadow-border)]">
          <ToolButton
            label="Add text"
            pressed={textMode}
            onClick={() => {
              setTextMode((on) => !on);
              setHighlightMode(false);
              setDrawMode(false);
              setShapeMode(false);
              setSignMode(false);
              setImageMode(false);
              setHandMode(false);
              setSelectMode(false);
              setCropMode(false);
              setSelectedId(null);
              setSelectedMarkId(null);
              setSelectedStampId(null);
              setSelectedPictureId(null);
              setSelectedShapeId(null);
            }}
          >
            <Type />
            Text
          </ToolButton>
          <ToolButton
            label="Highlight text"
            pressed={highlightMode}
            onClick={() => {
              setHighlightMode((on) => !on);
              setTextMode(false);
              setDrawMode(false);
              setShapeMode(false);
              setSignMode(false);
              setImageMode(false);
              setHandMode(false);
              setSelectMode(false);
              setCropMode(false);
              setSelectedId(null);
              setSelectedMarkId(null);
              setSelectedStampId(null);
              setSelectedPictureId(null);
              setSelectedShapeId(null);
            }}
          >
            <Highlighter />
            Highlight
          </ToolButton>
          <ToolButton
            label="Draw on the page"
            pressed={drawMode}
            onClick={() => {
              setDrawMode((on) => !on);
              setTextMode(false);
              setHighlightMode(false);
              setSignMode(false);
              setImageMode(false);
              setShapeMode(false);
              setHandMode(false);
              setSelectMode(false);
              setCropMode(false);
              setSelectedId(null);
              setSelectedMarkId(null);
              setSelectedStampId(null);
              setSelectedPictureId(null);
              setSelectedShapeId(null);
            }}
          >
            <PenTool />
            Draw
          </ToolButton>
          <ToolButton
            label="Draw a shape"
            pressed={shapeMode}
            onClick={() => {
              setShapeMode((on) => !on);
              setTextMode(false);
              setHighlightMode(false);
              setDrawMode(false);
              setSignMode(false);
              setImageMode(false);
              setHandMode(false);
              setSelectMode(false);
              setCropMode(false);
              setSelectedId(null);
              setSelectedMarkId(null);
              setSelectedStampId(null);
              setSelectedPictureId(null);
              setSelectedShapeId(null);
            }}
          >
            <Shapes />
            Shapes
          </ToolButton>
          <ToolButton
            label="Crop this page"
            pressed={cropMode}
            onClick={() => {
              setCropMode((on) => !on);
              setTextMode(false);
              setHighlightMode(false);
              setDrawMode(false);
              setShapeMode(false);
              setSignMode(false);
              setImageMode(false);
              setHandMode(false);
              setSelectMode(false);
              setSelectedId(null);
              setSelectedMarkId(null);
              setSelectedStampId(null);
              setSelectedPictureId(null);
              setSelectedShapeId(null);
            }}
          >
            <Crop />
            Crop
          </ToolButton>
          <ToolButton
            label="Add a signature"
            pressed={signMode}
            onClick={() => {
              setSignMode((on) => !on);
              setTextMode(false);
              setHighlightMode(false);
              setDrawMode(false);
              setShapeMode(false);
              setImageMode(false);
              setHandMode(false);
              setSelectMode(false);
              setCropMode(false);
              setSelectedId(null);
              setSelectedMarkId(null);
              setSelectedStampId(null);
              setSelectedPictureId(null);
              setSelectedShapeId(null);
            }}
          >
            <Stamp />
            Sign
          </ToolButton>
          <ToolButton
            label="Place an image"
            pressed={imageMode}
            onClick={() => {
              setImageMode((on) => !on);
              setTextMode(false);
              setHighlightMode(false);
              setDrawMode(false);
              setShapeMode(false);
              setSignMode(false);
              setHandMode(false);
              setSelectMode(false);
              setCropMode(false);
              setSelectedId(null);
              setSelectedMarkId(null);
              setSelectedStampId(null);
              setSelectedPictureId(null);
              setSelectedShapeId(null);
            }}
          >
            <ImageIcon />
            Image
          </ToolButton>
          <ToolButton
            label="Select a box"
            pressed={selectMode}
            onClick={() => {
              setSelectMode((on) => !on);
              setTextMode(false);
              setHighlightMode(false);
              setDrawMode(false);
              setShapeMode(false);
              setSignMode(false);
              setImageMode(false);
              setHandMode(false);
              setCropMode(false);
            }}
          >
            <MousePointer2 />
            Select
          </ToolButton>
          <ToolButton
            label="Drag the page"
            pressed={handMode}
            onClick={() => {
              setHandMode((on) => !on);
              setTextMode(false);
              setHighlightMode(false);
              setDrawMode(false);
              setShapeMode(false);
              setSignMode(false);
              setImageMode(false);
              setSelectMode(false);
              setCropMode(false);
              setSelectedId(null);
              setSelectedMarkId(null);
              setSelectedStampId(null);
              setSelectedPictureId(null);
              setSelectedShapeId(null);
            }}
          >
            <Hand />
            Hand
          </ToolButton>
          <span className="mx-1 hidden h-4 w-px bg-border sm:block" />
          <ToolButton label="Zoom out" disabled={zoom <= ZOOM_MIN} onClick={() => setZoom((value) => stepZoom(value, -1))}>
            <ZoomOut />
            Out
          </ToolButton>
          <label className="flex items-center gap-2 px-1">
            <input
              type="range"
              min={4}
              max={700}
              step={1}
              value={Math.round(zoom * 100)}
              aria-label="Zoom"
              onChange={(event) => setZoom(Number(event.target.value) / 100)}
              className="h-1.5 w-24 cursor-pointer accent-primary"
            />
            <span className="min-w-10 text-center text-xs tabular-nums text-muted-foreground">
              {Math.round(zoom * 100)}%
            </span>
          </label>
          <ToolButton label="Zoom in" disabled={zoom >= ZOOM_MAX} onClick={() => setZoom((value) => stepZoom(value, 1))}>
            <ZoomIn />
            In
          </ToolButton>
          <ToolButton
            label="Rotate 90°"
            onClick={() => void mutate("Rotating…", (bytes) => rotatePage(bytes, page))}
          >
            <RotateCw />
            Rotate
          </ToolButton>
          <ToolButton label="Move page up" disabled={page === 0} onClick={() => move(-1)}>
            <ChevronUp />
            Up
          </ToolButton>
          <ToolButton
            label="Move page down"
            disabled={page === doc.pageCount - 1}
            onClick={() => move(1)}
          >
            <ChevronDown />
            Down
          </ToolButton>
          <ToolButton
            label="Add a blank page after this one"
            onClick={() => void mutate("Adding page…", (bytes) => insertBlankPage(bytes, page), page + 1)}
          >
            <FilePlus />
            Blank
          </ToolButton>
          <ToolButton
            label="Delete page"
            onClick={() =>
              void mutate("Removing page…", (bytes) => removePages(bytes, [page]), Math.max(0, page - 1))
            }
          >
            <Trash2 />
            Delete
          </ToolButton>
          <label className="ml-1 flex items-center">
            <select
              aria-label="Add a template"
              defaultValue=""
              onChange={(event) => {
                const kind = event.target.value;
                event.currentTarget.value = "";
                if (kind === "registration" || kind === "invoice" || kind === "letter") void addTemplate(kind);
              }}
              className="h-7 rounded-md bg-background px-2 text-xs text-foreground"
            >
              <option value="">Template</option>
              <option value="registration">Registration form</option>
              <option value="invoice">Invoice</option>
              <option value="letter">Letter</option>
            </select>
          </label>
        </div>
        {highlightMode && (
          <div className="flex flex-col gap-2 rounded-lg bg-secondary p-2 sm:flex-row sm:flex-wrap sm:items-center">
            <p className="text-sm text-muted-foreground sm:flex-1">
              Click a line to highlight it, or drag to mark a region.
            </p>
            {selectedMark && (
              <Button
                variant="ghost"
                onClick={() => {
                  removeHighlight(doc.id, selectedMark.id);
                  setSelectedMarkId(null);
                }}
              >
                <Trash2 />
                Remove highlight
              </Button>
            )}
          </div>
        )}
        {drawMode && (
          <div className="flex flex-col gap-2 rounded-lg bg-secondary p-2 sm:flex-row sm:flex-wrap sm:items-center">
            <p className="text-sm text-muted-foreground sm:flex-1">
              Draw on the page. Undo takes back the last stroke.
            </p>
            <div className="flex rounded-full bg-card p-1">
              {PEN.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPenWidth(item.width)}
                  className={cn(
                    "h-8 rounded-full px-2.5 text-xs",
                    penWidth === item.width
                      ? "bg-primary text-primary-foreground"
                      : "text-foreground hover:bg-muted",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <Button variant="ghost" disabled={ink.length === 0} onClick={() => undoStroke(doc.id)}>
              <Undo2 />
              Undo
            </Button>
          </div>
        )}
        {shapeMode && (
          <div className="flex flex-col gap-2 rounded-lg bg-secondary p-2">
            <p className="text-sm text-muted-foreground">
              Drag on the page. Rectangle, rounded rectangle, ellipse, or line. Drag the grip to move, a corner to resize.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-full bg-card p-1">
                {SHAPE_KINDS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={(selectedShape?.kind ?? shapeKind) === item.id}
                    onClick={() => {
                      setShapeKind(item.id);
                      if (selectedShape) patchShape(doc.id, selectedShape.id, { kind: item.id });
                    }}
                    className={cn(
                      "inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs",
                      (selectedShape?.kind ?? shapeKind) === item.id
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground hover:bg-muted",
                    )}
                  >
                    {item.id === "rect" ? (
                      <Square className="size-4" />
                    ) : item.id === "round" ? (
                      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <rect x="3" y="3" width="18" height="18" rx="5" />
                      </svg>
                    ) : item.id === "ellipse" ? (
                      <Circle className="size-4" />
                    ) : (
                      <Minus className="size-4" />
                    )}
                    {item.label}
                  </button>
                ))}
              </div>
              <ColorPalette
                label="Line"
                shape="circle"
                value={selectedShape?.color ?? color}
                options={(Object.keys(TEXT_COLORS) as TextColor[]).map((id) => ({
                  id,
                  label: TEXT_COLORS[id].label,
                  css: TEXT_COLORS[id].css,
                }))}
                onPick={(item) => {
                  setColor(item);
                  if (selectedShape) patchShape(doc.id, selectedShape.id, { color: item });
                }}
              />
              <ColorPalette
                label="Fill"
                shape="square"
                value={selectedShape?.fill ?? fill}
                options={(Object.keys(TEXT_FILLS) as TextFill[]).map((id) => ({
                  id,
                  label: TEXT_FILLS[id].label,
                  css: TEXT_FILLS[id].css,
                  none: id === "none",
                }))}
                onPick={(item) => {
                  setFill(item);
                  if (selectedShape) patchShape(doc.id, selectedShape.id, { fill: item });
                }}
              />
              <div className="flex rounded-full bg-card p-1">
                {SHAPE_WEIGHTS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setShapeWeight(item.width);
                      if (selectedShape) patchShape(doc.id, selectedShape.id, { weight: item.width });
                    }}
                    className={cn(
                      "h-8 rounded-full px-2.5 text-xs",
                      (selectedShape?.weight ?? shapeWeight) === item.width
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground hover:bg-muted",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        {signMode && (
          <div className="flex flex-col gap-2 rounded-lg bg-secondary p-2">
            <p className="text-sm text-muted-foreground">
              {signature
                ? "Click the page to stamp your signature, date, time, and IP. Drag the grip to move it."
                : "Draw your name in the pad, or type it, then click the page."}
            </p>
            <p className="text-xs text-muted-foreground">
              {formatSignTime()}
              {ipStatus === "loading"
                ? " · looking up IP…"
                : signerIp
                  ? ` · IP ${signerIp}`
                  : " · IP unavailable"}
            </p>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
              <SignPad paths={signPaths} onChange={setSignPaths} />
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Or type a name
                  <Input
                    value={signName}
                    placeholder="Jane Doe"
                    aria-label="Typed signature"
                    onChange={(event) => setSignName(event.target.value)}
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSignPaths([]);
                      setSignName("");
                    }}
                  >
                    Clear pad
                  </Button>
                  {selectedStamp && (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        removeStamp(doc.id, selectedStamp.id);
                        setSelectedStampId(null);
                      }}
                    >
                      <Trash2 />
                      Remove stamp
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
        {imageMode && (
          <div className="flex flex-col gap-2 rounded-lg bg-secondary p-2 sm:flex-row sm:flex-wrap sm:items-center">
            <p className="text-sm text-muted-foreground sm:flex-1">
              {pendingPicture
                ? "Click the page to place the image. Drag a corner to resize."
                : "Choose a photo, then click the page to place it."}
            </p>
            <input
              ref={imageInput}
              type="file"
              accept="image/png,image/jpeg,image/jpg,image/webp,image/gif"
              className="sr-only"
              aria-label="Choose image"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                void readPageImage(file)
                  .then(setPendingPicture)
                  .catch((err) => {
                    console.error(err);
                    toast.error("Couldn’t read that image.");
                  });
              }}
            />
            <Button variant="outline" onClick={() => imageInput.current?.click()}>
              <ImageIcon />
              {pendingPicture ? "Change image" : "Choose image"}
            </Button>
            {pendingPicture && (
              <img
                src={pendingPicture.dataUrl}
                alt=""
                className="h-8 w-12 rounded-xs object-cover shadow-[var(--shadow-border)]"
              />
            )}
          </div>
        )}
        {cropMode && (
          <p className="rounded-lg bg-secondary px-3 py-1.5 text-xs text-muted-foreground">
            Drag to draw the area, drag the box to move it, turn the handle, then click the check.
          </p>
        )}
        {selectMode && !selected && (
          <p className="rounded-lg bg-secondary px-3 py-2 text-sm text-muted-foreground">
            Click a text box, highlight, image, shape, or signature to select it.
          </p>
        )}
        {(textMode || selected) && (
          <div className="flex flex-col gap-2 rounded-lg bg-secondary p-2 sm:flex-row sm:flex-wrap sm:items-center">
            <p className="text-sm text-muted-foreground sm:flex-1">
              {selectMode
                ? "Select is on. Click a text box, highlight, image, shape, or signature."
                : "Click empty space to add a box. The original words stay as they are. Drag the grip to move, a corner to resize."}
            </p>
            <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              Size
              <Input
                type="number"
                min={1}
                max={72}
                step={0.5}
                value={selected?.size ?? size}
                aria-label="Font size"
                className="h-7 w-16 px-2 text-xs"
                onChange={(event) => {
                  const raw = Number(event.target.value);
                  const next = Math.max(1, Math.min(72, Number.isFinite(raw) ? Math.round(raw * 2) / 2 : 14));
                  setSize(next);
                  if (selected) patchTextBox(doc.id, selected.id, { size: next });
                }}
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              Font
              <select
                aria-label="Font"
                value={selected?.font ?? font}
                onChange={(event) => {
                  const next = event.target.value as TextFont;
                  setFont(next);
                  if (selected) patchTextBox(doc.id, selected.id, { font: next });
                }}
                className="h-7 rounded-md bg-card px-2 text-xs text-foreground shadow-[var(--shadow-border)]"
              >
                {(Object.keys(TEXT_FONTS) as TextFont[]).map((item) => (
                  <option key={item} value={item}>
                    {TEXT_FONTS[item].label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex rounded-full bg-card p-1">
              <button
                type="button"
                aria-label="Bold"
                aria-pressed={selected?.bold ?? bold}
                onClick={() => {
                  const next = !(selected?.bold ?? bold);
                  setBold(next);
                  if (selected) patchTextBox(doc.id, selected.id, { bold: next });
                }}
                className={cn(
                  "inline-flex size-8 items-center justify-center rounded-full",
                  (selected?.bold ?? bold)
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground hover:bg-muted",
                )}
              >
                <Bold className="size-4" />
              </button>
              <button
                type="button"
                aria-label="Italic"
                aria-pressed={selected?.italic ?? italic}
                onClick={() => {
                  const next = !(selected?.italic ?? italic);
                  setItalic(next);
                  if (selected) patchTextBox(doc.id, selected.id, { italic: next });
                }}
                className={cn(
                  "inline-flex size-8 items-center justify-center rounded-full",
                  (selected?.italic ?? italic)
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground hover:bg-muted",
                )}
              >
                <Italic className="size-4" />
              </button>
            </div>
            <ColorPalette
              label="Text"
              shape="circle"
              value={selected?.color ?? color}
              options={(Object.keys(TEXT_COLORS) as TextColor[]).map((id) => ({
                id,
                label: TEXT_COLORS[id].label,
                css: TEXT_COLORS[id].css,
              }))}
              onPick={(item) => {
                setColor(item);
                if (selected) patchTextBox(doc.id, selected.id, { color: item });
              }}
            />
            <ColorPalette
              label="Background"
              shape="square"
              value={selected?.fill ?? fill}
              options={(Object.keys(TEXT_FILLS) as TextFill[]).map((id) => ({
                id,
                label: TEXT_FILLS[id].label,
                css: TEXT_FILLS[id].css,
                none: id === "none",
              }))}
              onPick={(item) => {
                setFill(item);
                if (selected) patchTextBox(doc.id, selected.id, { fill: item });
              }}
            />
            <ColorPalette
              label="Border"
              shape="square"
              value={selected?.border ?? border}
              options={[
                { id: "none" as const, label: "Transparent", css: "transparent", none: true },
                ...(Object.keys(TEXT_COLORS) as TextColor[]).map((id) => ({
                  id,
                  label: TEXT_COLORS[id].label,
                  css: TEXT_COLORS[id].css,
                })),
              ]}
              onPick={(item) => {
                setBorder(item);
                if (selected) patchTextBox(doc.id, selected.id, { border: item });
              }}
            />
            <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              Edge
              <select
                aria-label="Border thickness"
                value={String(selected?.borderWeight ?? borderWeight)}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setBorderWeight(next);
                  if (selected) patchTextBox(doc.id, selected.id, { borderWeight: next });
                }}
                className="h-7 rounded-md bg-card px-2 text-xs text-foreground shadow-[var(--shadow-border)]"
              >
                <option value="1">Fine</option>
                <option value="2">Medium</option>
                <option value="3.5">Thick</option>
                <option value="6">Heavy</option>
              </select>
            </label>
            {selected && (
              <Button
                variant="ghost"
                onClick={() => {
                  removeTextBox(doc.id, selected.id);
                  setSelectedId(null);
                }}
              >
                <Trash2 />
                Remove box
              </Button>
            )}
          </div>
        )}
        <div className="flex h-7 items-center justify-end gap-2">
          <label className="flex w-52 min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <span className="shrink-0">File name</span>
            <Input
              value={outputName}
              placeholder={`${doc.name}-edited`}
              aria-label="File name"
              onChange={(event) => setOutputName(event.target.value)}
              className="h-7 px-2 text-xs"
            />
          </label>
          <select
            aria-label="Image resolution"
            value={imageQuality}
            onChange={(event) => setImageQuality(event.target.value === "highest" ? "highest" : "standard")}
            className="h-7 rounded-md bg-card px-2 text-xs text-foreground shadow-[var(--shadow-border)]"
          >
            <option value="standard">Standard image</option>
            <option value="highest">Highest image</option>
          </select>
          <Button className="h-7 shrink-0 px-3 text-xs" variant="outline" disabled={busy} onClick={() => void onSaveImage()}>
            Save image
          </Button>
          <Button className="h-7 shrink-0 px-3 text-xs" disabled={busy} onClick={() => void onSave()}>
            Save PDF
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      {docs.length > 1 && (
        <div className="flex gap-2 overflow-x-auto">
          {docs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActive(item.id);
                setFocus(0);
                setSelectedId(null);
              }}
              className={cn(
                "h-8 shrink-0 rounded-sm px-2.5 text-xs",
                item.id === doc.id ? "bg-primary text-primary-foreground" : "bg-secondary",
              )}
            >
              {item.name}
            </button>
          ))}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-3 lg:grid-cols-[112px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
        <ol className="flex gap-2 overflow-x-auto pr-1 lg:max-h-full lg:flex-col lg:overflow-y-auto">
          {Array.from({ length: doc.pageCount }, (_, index) => (
            <li key={index} className="w-16 shrink-0 lg:w-auto">
              <button
                type="button"
                onClick={() => {
                  setFocus(index);
                  setSelectedId(null);
                }}
                className={cn(
                  "relative block w-full overflow-hidden rounded-xs bg-muted shadow-[var(--shadow-page)]",
                  index === page && "ring-2 ring-foreground ring-offset-2 ring-offset-background",
                )}
                aria-label={`Show page ${index + 1}`}
                aria-current={index === page}
              >
                <span className="relative block aspect-[8.5/11]">
                  {doc.thumbs[index] ? (
                    <img src={doc.thumbs[index]} alt="" className="size-full object-cover" />
                  ) : (
                    <span className="page-skeleton absolute inset-0" />
                  )}
                </span>
                <span className="absolute bottom-1 left-1 rounded-full bg-primary/90 px-1.5 font-mono text-xs tabular-nums text-primary-foreground">
                  {index + 1}
                </span>
              </button>
            </li>
          ))}
        </ol>

        <figure
          ref={stageRef}
          className={cn(
            "relative h-full min-h-0 w-full overflow-auto rounded-xl bg-desk shadow-[var(--shadow-border)] [container-type:size]",
            handMode && "cursor-grab active:cursor-grabbing",
          )}
          onPointerDown={onPanDown}
          onPointerMove={onPanMove}
          onPointerUp={onPanUp}
          onPointerCancel={onPanUp}
          onScroll={onStageScroll}
        >
          <div
            className="grid min-h-full min-w-full place-items-center"
            style={{
              width: `max(100%, calc(min(96cqw, calc(92cqh * 8.5 / 11)) * ${zoom} + 1.5rem))`,
              height: `max(100%, calc(min(96cqw, calc(92cqh * 8.5 / 11)) * ${zoom} * 11 / 8.5 + 1.5rem))`,
            }}
          >
          <div style={{ width: `calc(min(96cqw, calc(92cqh * 8.5 / 11)) * ${zoom})` }}>
          <PageStage
            docId={doc.id}
            bytes={doc.bytes}
            page={page}
            fallback={doc.thumbs[page]}
            textMode={textMode}
            highlightMode={highlightMode}
            drawMode={drawMode}
            handMode={handMode}
            selectMode={selectMode}
            boxes={boxes}
            marks={marks}
            strokes={ink}
            selectedId={selectedId}
            selectedMarkId={selectedMarkId}
            font={font}
            size={size}
            bold={bold}
            italic={italic}
            fill={fill}
            color={color}
            border={selected?.border ?? border}
            borderWeight={selected?.borderWeight ?? borderWeight}
            penWidth={penWidth}
            signature={signature}
            picture={pendingPicture}
            onSelect={setSelectedId}
            onAdd={onAddBox}
            onPatch={(id, patch) => patchTextBox(doc.id, id, patch)}
            onRemove={(id) => {
              removeTextBox(doc.id, id);
              if (selectedId === id) setSelectedId(null);
            }}
            onSelectMark={setSelectedMarkId}
            onAddMark={(mark) => {
              addHighlight(doc.id, mark);
              setSelectedMarkId(mark.id);
            }}
            onPatchMark={(id, patch) => patchHighlight(doc.id, id, patch)}
            onRemoveMark={(id) => {
              removeHighlight(doc.id, id);
              if (selectedMarkId === id) setSelectedMarkId(null);
            }}
            onAddStroke={(stroke) => addStroke(doc.id, stroke)}
            signMode={signMode}
            stamps={signs}
            selectedStampId={selectedStampId}
            onSelectStamp={setSelectedStampId}
            onAddStamp={(stamp) => {
              addStamp(doc.id, stamp);
              setSelectedStampId(stamp.id);
            }}
            onPatchStamp={(id, patch) => patchStamp(doc.id, id, patch)}
            onRemoveStamp={(id) => {
              removeStamp(doc.id, id);
              if (selectedStampId === id) setSelectedStampId(null);
            }}
            imageMode={imageMode}
            pictures={pics}
            selectedPictureId={selectedPictureId}
            onSelectPicture={setSelectedPictureId}
            onAddPicture={(item) => {
              addPicture(doc.id, item);
              setSelectedPictureId(item.id);
            }}
            onPatchPicture={(id, patch) => patchPicture(doc.id, id, patch)}
            onRemovePicture={(id) => {
              removePicture(doc.id, id);
              if (selectedPictureId === id) setSelectedPictureId(null);
            }}
            shapeMode={shapeMode}
            cropMode={cropMode}
            onCrop={(rect) => void mutate("Cropping…", (bytes) => cropPage(bytes, page, rect))}
            shapes={drawn}
            selectedShapeId={selectedShapeId}
            shapeKind={selectedShape?.kind ?? shapeKind}
            shapeWeight={selectedShape?.weight ?? shapeWeight}
            onSelectShape={setSelectedShapeId}
            onAddShape={(shape) => {
              addShape(doc.id, shape);
              setSelectedShapeId(shape.id);
            }}
            onPatchShape={(id, patch) => patchShape(doc.id, id, patch)}
            onRemoveShape={(id) => {
              removeShape(doc.id, id);
              if (selectedShapeId === id) setSelectedShapeId(null);
            }}
          />
          </div>
          </div>
        </figure>
      </div>

      <div className="flex flex-col gap-1">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Lite
        </p>
        <h2 className="font-display text-2xl leading-tight">{doc.name}</h2>
        <p className="text-sm tabular-nums text-muted-foreground">
          Page {page + 1} of {doc.pageCount}
          {boxes.length > 0
            ? ` · ${boxes.length} text change${boxes.length === 1 ? "" : "s"}`
            : ""}
          {marks.length > 0
            ? ` · ${marks.length} highlight${marks.length === 1 ? "" : "s"}`
            : ""}
          {ink.length > 0 ? ` · ${ink.length} stroke${ink.length === 1 ? "" : "s"}` : ""}
          {signs.length > 0
            ? ` · ${signs.length} signature${signs.length === 1 ? "" : "s"}`
            : ""}
          {pics.length > 0 ? ` · ${pics.length} image${pics.length === 1 ? "" : "s"}` : ""}
          {drawn.length > 0 ? ` · ${drawn.length} shape${drawn.length === 1 ? "" : "s"}` : ""}
        </p>
        <p className="text-xs text-muted-foreground">
          Ctrl+Z undo · Ctrl+Shift+Z redo · Delete · Page Up/Down · Scroll when zoomed · Ctrl + mouse wheel zooms · Select grabs a box · Hand drags the page
        </p>
      </div>
      </div>
    </div>
  );
}

function ColorPalette<T extends string>({
  label,
  value,
  options,
  shape,
  onPick,
}: {
  label: string;
  value: T;
  options: Array<{ id: T; label: string; css: string; none?: boolean }>;
  shape: "circle" | "square";
  onPick: (id: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = options.find((item) => item.id === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    window.addEventListener("pointerdown", onPointer);
    return () => window.removeEventListener("pointerdown", onPointer);
  }, [open]);

  function swatchStyle(item: { css: string; none?: boolean } | undefined) {
    if (!item) return undefined;
    return {
      backgroundColor: item.none ? "transparent" : item.css,
      backgroundImage: item.none
        ? "linear-gradient(45deg, #d9d1c3 25%, transparent 25%, transparent 75%, #d9d1c3 75%), linear-gradient(45deg, #d9d1c3 25%, #faf7f0 25%, #faf7f0 75%, #d9d1c3 75%)"
        : undefined,
      backgroundSize: item.none ? "8px 8px" : undefined,
      backgroundPosition: item.none ? "0 0, 4px 4px" : undefined,
    };
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${label} color`}
        onClick={() => setOpen((on) => !on)}
        className="inline-flex h-7 items-center gap-1.5 rounded-md bg-card px-2 text-xs text-foreground shadow-[var(--shadow-border)]"
      >
        <span
          className={cn("block size-3.5 ring-1 ring-border", shape === "circle" ? "rounded-full" : "rounded-xs")}
          style={swatchStyle(current)}
        />
        {label}
      </button>
      {open && (
        <div className="absolute left-0 top-[calc(100%+4px)] z-40 w-44 rounded-lg bg-card p-2 shadow-[var(--shadow-border)]">
          <div className="grid grid-cols-5 gap-1">
            {options.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                aria-pressed={value === item.id}
                title={item.label}
                onClick={() => {
                  onPick(item.id);
                  setOpen(false);
                }}
                className={cn(
                  "flex size-7 items-center justify-center rounded-md",
                  value === item.id ? "ring-2 ring-foreground" : "hover:bg-muted",
                )}
              >
                <span
                  className={cn("block size-5 ring-1 ring-border", shape === "circle" ? "rounded-full" : "rounded-xs")}
                  style={swatchStyle(item)}
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ToolButton({
  children,
  label,
  onClick,
  disabled,
  pressed,
}: {
  children: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <Button
      variant={pressed ? "default" : "ghost"}
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      className="h-7 gap-1 px-2 text-xs [&_svg]:size-3.5"
    >
      {children}
    </Button>
  );
}

function SignPad({
  paths,
  onChange,
}: {
  paths: Array<Array<{ nx: number; ny: number }>>;
  onChange: (paths: Array<Array<{ nx: number; ny: number }>>) => void;
}) {
  const live = useRef<Array<{ nx: number; ny: number }>>([]);
  const [draft, setDraft] = useState<Array<{ nx: number; ny: number }>>([]);

  function pointFromEvent(event: ReactPointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    return {
      nx: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      ny: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    };
  }

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    const point = pointFromEvent(event);
    if (!point) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    live.current = [point];
    setDraft([point]);
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (live.current.length === 0) return;
    const point = pointFromEvent(event);
    if (!point) return;
    const last = live.current[live.current.length - 1];
    if (last && Math.hypot(point.nx - last.nx, point.ny - last.ny) < 0.008) return;
    live.current = [...live.current, point];
    setDraft(live.current);
  }

  function onPointerUp() {
    const next = live.current;
    live.current = [];
    setDraft([]);
    if (next.length === 0) return;
    onChange([...paths, next]);
  }

  function pathD(points: Array<{ nx: number; ny: number }>) {
    if (points.length === 0) return "";
    if (points.length === 1 && points[0]) {
      return `M ${points[0].nx} ${points[0].ny} L ${points[0].nx + 0.002} ${points[0].ny}`;
    }
    return points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.nx} ${point.ny}`).join(" ");
  }

  return (
    <svg
      aria-label="Signature pad"
      className="h-28 w-full max-w-md touch-none rounded-md bg-card text-foreground shadow-[var(--shadow-border)]"
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <line x1="0.06" y1="0.72" x2="0.94" y2="0.72" stroke="currentColor" strokeOpacity="0.2" strokeWidth="0.012" />
      {[...paths, draft].map((path, index) => (
        <path
          key={index}
          d={pathD(path)}
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          strokeWidth="2"
        />
      ))}
    </svg>
  );
}
