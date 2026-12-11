import { useEffect, useRef } from "react";
import { BackHandler, Keyboard } from "react-native";

export function useDocumentBack(open: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (Keyboard.isVisible()) Keyboard.dismiss();
      else latest.current();
      return true;
    });
    return () => sub.remove();
  }, [open]);
}
