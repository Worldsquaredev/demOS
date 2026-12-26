/**
 * Product tours on the phone (owner, 2026-12-21; steps in
 * vendor/core/help/tours.ts). A tour starts the first time a person opens
 * that part of the app and points at elements registered with
 * `useTourTarget('...')`. Skip, Back, or finishing marks it seen on this
 * phone; Help & tips can show the tours again. Screen readers hear each step
 * (the card is a modal with a live title); nothing moves when the system
 * asks to reduce motion.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, Platform, StatusBar, View, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseSeen, serializeSeen, tourSteps, type TourId } from './vendor/core/help/tours';
import { Btn, Txt } from './ui';
import { useTheme } from './theme';

const KEY = 'demos.tours.seen.v1';
type TargetRef = React.RefObject<React.ComponentRef<typeof View> | null>;
const targets = new Map<string, TargetRef>();

/** Spread on a View the tour may point at: `<View {...useTourTarget('groups-invite')}>`. */
export function useTourTarget(id: string): { ref: TargetRef; collapsable: false } {
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  useEffect(() => { targets.set(id, ref); return () => { if (targets.get(id) === ref) targets.delete(id); }; }, [id]);
  return { ref, collapsable: false };
}

/** A View the tour may point at, for places where a hook is awkward. */
export function TourTarget({ id, children }: { id: string; children: React.ReactNode }) {
  return <View {...useTourTarget(id)}>{children}</View>;
}
/** Starts a tour from inside JSX (see useTour). */
export function TourStart({ id, enabled = true }: { id: TourId; enabled?: boolean }) { useTour(id, enabled); return null; }

export async function resetTours(): Promise<void> { await AsyncStorage.removeItem(KEY).catch(() => {}); }
async function markSeen(id: TourId) {
  const seen = parseSeen(await AsyncStorage.getItem(KEY).catch(() => null));
  seen.add(id);
  await AsyncStorage.setItem(KEY, serializeSeen(seen)).catch(() => {});
}

type Active = { id: TourId; index: number } | null;
const Ctx = createContext<{ start: (id: TourId) => void } | null>(null);

/** Starts the tour the first time this screen is shown (after it has drawn). */
export function useTour(id: TourId, enabled = true) {
  const ctx = useContext(Ctx);
  useEffect(() => {
    if (!enabled || !ctx) return;
    let cancelled = false;
    const t = setTimeout(() => {
      void AsyncStorage.getItem(KEY).then((raw) => { if (!cancelled && !parseSeen(raw).has(id)) ctx.start(id); }).catch(() => {});
    }, 800);
    return () => { cancelled = true; clearTimeout(t); };
  }, [id, enabled, ctx]);
}

type Box = { x: number; y: number; w: number; h: number };
/** Wide enough to cover the whole screen around the highlighted element. */
const MASK = 3000;

export function TourProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState<Active>(null);
  const [box, setBox] = useState<Box | null>(null);
  const start = useCallback((id: TourId) => setActive((a) => a ?? { id, index: 0 }), []);
  const activeId = active?.id;
  const steps = useMemo(() => (activeId ? tourSteps(activeId, 'phone') : []), [activeId]);
  const step = active ? steps[active.index] : undefined;
  const { width, height } = useWindowDimensions();
  const t = useTheme();

  useEffect(() => {
    setBox(null);
    if (!step) return;
    AccessibilityInfo.announceForAccessibility?.(`${step.title}. ${step.body}`);
    const ref = step.target ? targets.get(step.target) : undefined;
    const timer = setTimeout(() => {
      // The modal covers the status bar (statusBarTranslucent); window
      // coordinates start below it on Android.
      const top = Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0;
      ref?.current?.measureInWindow?.((x, y, w, h) => { if (w > 0 && h > 0) setBox({ x, y: y + top, w, h }); });
    }, 120);
    return () => clearTimeout(timer);
  }, [step]);

  const close = () => { if (active) void markSeen(active.id); setActive(null); };
  const last = !!active && active.index === steps.length - 1;
  const pad = 6;
  const cardAtTop = !!box && box.y > height / 2;
  const dim = 'rgba(0,0,0,0.55)';

  return (
    <Ctx.Provider value={{ start }}>
      {children}
      <Modal visible={!!step} transparent animationType="none" statusBarTranslucent onRequestClose={close}>
        {!!step && <View style={{ flex: 1 }}>
          {box ? <>
            {/* One view with a very wide border: the hole in the middle keeps the
                app's rounded corners (radius 12), which four rectangles could not. */}
            <View pointerEvents="none" style={{
              position: 'absolute', left: box.x - pad - MASK, top: box.y - pad - MASK,
              width: box.w + pad * 2 + MASK * 2, height: box.h + pad * 2 + MASK * 2,
              borderWidth: MASK, borderColor: dim, borderRadius: MASK + 12,
            }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: box.x - pad, top: box.y - pad, width: box.w + pad * 2, height: box.h + pad * 2, borderRadius: 12, borderWidth: 2, borderColor: t.primary }} />
          </> : <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: dim }} />}
          <View accessibilityViewIsModal style={{
            position: 'absolute', left: 16, width: Math.min(width - 32, 480),
            ...(box ? (cardAtTop ? { top: 48 } : { bottom: 32 }) : { top: height / 3 }),
            backgroundColor: t.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: t.border,
          }}>
            <Txt variant="label">{`Step ${active!.index + 1} of ${steps.length}`}</Txt>
            <Txt variant="h2" accessibilityRole="header">{step.title}</Txt>
            <Txt variant="p">{step.body}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Btn label={last ? 'Done' : 'Next'} onPress={() => (last ? close() : setActive({ ...active!, index: active!.index + 1 }))} />
              {active!.index > 0 && <Btn label="Back" variant="secondary" onPress={() => setActive({ ...active!, index: active!.index - 1 })} />}
              {!last && <Btn label="Skip tour" variant="ghost" onPress={close} />}
            </View>
          </View>
        </View>}
      </Modal>
    </Ctx.Provider>
  );
}
