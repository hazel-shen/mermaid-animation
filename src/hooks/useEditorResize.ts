import { useState, useRef, useCallback, useEffect } from 'react';

interface UseEditorResizeReturn {
  editorWidth: number;
  isResizing: boolean;
  handleResizeStart: (e: React.MouseEvent) => void;
}

export const useEditorResize = (initialWidth = 320): UseEditorResizeReturn => {
  const [editorWidth, setEditorWidth] = useState(initialWidth);
  const [isResizing, setIsResizing] = useState(false);
  const cleanupResizeRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupResizeRef.current?.(), []);

  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    cleanupResizeRef.current?.();

    const startX = e.clientX;
    const bodyStyle = document.body.style;
    const previousCursor = bodyStyle.cursor;
    const previousCursorPriority = bodyStyle.getPropertyPriority('cursor');
    const selectionStyles = ['user-select', '-webkit-user-select'].map(property => ({
      property,
      value: bodyStyle.getPropertyValue(property),
      priority: bodyStyle.getPropertyPriority(property),
    }));

    const onMove = (ev: MouseEvent) => {
      const delta = ev.clientX - startX;
      setEditorWidth(Math.min(Math.max(editorWidth + delta, 180), 600));
    };
    const cleanupResize = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('blur', endResize);
      bodyStyle.setProperty('cursor', previousCursor, previousCursorPriority);
      // Some browsers expose the two selection properties as aliases. Clear
      // missing declarations before restoring any saved values.
      for (const { property, value } of selectionStyles) {
        if (!value) bodyStyle.removeProperty(property);
      }
      for (const { property, value, priority } of selectionStyles) {
        if (value) bodyStyle.setProperty(property, value, priority);
      }
      cleanupResizeRef.current = null;
    };
    const endResize = () => {
      cleanupResize();
      setIsResizing(false);
    };
    const onMouseUp = (ev: MouseEvent) => {
      if (ev.button === 0) endResize();
    };

    cleanupResizeRef.current = cleanupResize;
    setIsResizing(true);
    bodyStyle.cursor = 'col-resize';
    for (const { property } of selectionStyles) bodyStyle.setProperty(property, 'none', 'important');
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('blur', endResize);
  }, [editorWidth]);

  return { editorWidth, isResizing, handleResizeStart };
};
