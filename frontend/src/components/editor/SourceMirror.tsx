/**
 * The model's code in a CodeMirror editor that always shows the store's text.
 *
 * @uiw/react-codemirror holds back a new `value` until typing has stopped, for
 * 200 ticks of a 1 ms timer: most of a second here, several on a busy
 * computer. An edit's reply or an Undo that came in that time wasn't shown, so
 * the next key went on the text from before it, which took the edit out of the
 * code; then the text held back replaced what had been typed (#784).
 *
 * So its `value` is only the text to start with. From then on a change to the
 * store's text is put in the editor as it is made, before another key can be
 * handled, and only where the two differ: the cursor and the lines in view
 * stay with the code they are on.
 */
import CodeMirror, { ExternalChange, type ReactCodeMirrorProps, type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import type { EditorView } from "@codemirror/view";
import { forwardRef, useCallback, useEffect, useRef, useState } from "react";
import { useModelStore } from "@/stores/modelStore";
import { changedPart, changingTogether, onChangedTogether } from "@/utils/editorText";

function show(view: EditorView, text: string): void {
  const change = changedPart(view.state.doc.toString(), text);
  // Marked as the component marks its own, so it isn't reported as typing.
  if (change) view.dispatch({ changes: change, annotations: [ExternalChange.of(true)] });
}

export const SourceMirror = forwardRef<ReactCodeMirrorRef, Omit<ReactCodeMirrorProps, "value" | "onCreateEditor">>(
  function SourceMirror(props, ref) {
    const [start] = useState(() => useModelStore.getState().source);
    const view = useRef<EditorView | null>(null);
    const created = useCallback((made: EditorView) => {
      view.current = made;
      show(made, useModelStore.getState().source);
    }, []);
    useEffect(() => {
      const update = () => {
        if (view.current && !changingTogether()) show(view.current, useModelStore.getState().source);
      };
      const offStore = useModelStore.subscribe((now, before) => {
        if (now.source !== before.source) update();
      });
      const offTogether = onChangedTogether(update);
      return () => {
        offStore();
        offTogether();
      };
    }, []);
    return <CodeMirror {...props} ref={ref} value={start} onCreateEditor={created} />;
  },
);
