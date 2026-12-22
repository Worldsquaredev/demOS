/**
 * M5a navigation shell — a small state-stack navigator (no navigation
 * library — M5a adds no native deps): a tab (Home / Communities /
 * Settings) plus a pushed route stack, hardware BackHandler wired, and
 * a bottom tab bar with lucide-style line icons drawn in
 * react-native-svg. The screen fade honors
 * AccessibilityInfo.isReduceMotionEnabled; motion never carries meaning.
 */
import { useTourTarget } from './tour';
import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import {
  AccessibilityInfo, Animated, BackHandler, Image, Platform,
  Text, TouchableOpacity, View,
} from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import { useTheme, radius } from './theme';
import { font } from './ui';

/* ------------------------------- Navigator ------------------------------- */

export interface Route { name: string; params?: Record<string, unknown> }

export interface Nav {
  tab: TabName;
  /** Current pushed route, or null when on a tab root. */
  route: Route | null;
  setTab: (t: TabName) => void;
  navigate: (name: string, params?: Record<string, unknown>) => void;
  /** Swap the current pushed route for another (e.g. editor → detail after
   *  save, so Back lands on the route below the editor, not the editor). */
  replace: (name: string, params?: Record<string, unknown>) => void;
  goBack: () => void;
}

export type TabName = 'home' | 'communities' | 'settings';

const NavContext = createContext<Nav | null>(null);
export function useNav(): Nav {
  const n = useContext(NavContext);
  if (!n) throw new Error('useNav outside NavigatorProvider');
  return n;
}

export function NavigatorProvider({ children }: { children: React.ReactNode }) {
  const [tab, setTabState] = useState<TabName>('home');
  // Empty by default — the app opens on the Home tab, including right
  // after a fresh create/restore.
  const [stack, setStack] = useState<Route[]>([]);
  const stackRef = useRef(stack);
  stackRef.current = stack;

  const setTab = useCallback((t: TabName) => {
    setTabState(t);
    setStack([]); // switching tabs resets the pushed stack
  }, []);
  const navigate = useCallback((name: string, params?: Record<string, unknown>) => {
    setStack((s) => [...s, { name, params }]);
  }, []);
  const replace = useCallback((name: string, params?: Record<string, unknown>) => {
    setStack((s) => [...s.slice(0, -1), { name, params }]);
  }, []);
  const goBack = useCallback(() => {
    setStack((s) => s.slice(0, -1));
  }, []);

  // Hardware back pops the stack first, then falls through to exit.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stackRef.current.length > 0) { goBack(); return true; }
      return false;
    });
    return () => sub.remove();
  }, [goBack]);

  const nav = useMemo<Nav>(() => ({
    tab, route: stack[stack.length - 1] ?? null, setTab, navigate, replace, goBack,
  }), [tab, stack, setTab, navigate, replace, goBack]);

  return <NavContext.Provider value={nav}>{children}</NavContext.Provider>;
}

/* --------------------------------- Icons ---------------------------------- */

export type IconName =
  | 'home' | 'users' | 'settings' | 'plus' | 'check' | 'x'
  | 'chevron' | 'back' | 'vote' | 'file' | 'clock'
  | 'flag' | 'shield' | 'activity' | 'eye-off' | 'bug' | 'refresh' | 'grip' | 'chart';

/** Minimal lucide-style line-icon set (24dp grid, stroke 2). */
export function Icon({ name, color, size = 22 }: { name: IconName; color: string; size?: number }) {
  const p = { stroke: color, strokeWidth: 2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      {name === 'home' && (
        <>
          <Path {...p} d="M3 10.5 12 3l9 7.5" />
          <Path {...p} d="M5 9.5V21h14V9.5" />
          <Path {...p} d="M9 21v-6h6v6" />
        </>
      )}
      {name === 'users' && (
        <>
          <Path {...p} d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <Circle {...p} cx="9" cy="7" r="4" />
          <Path {...p} d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <Path {...p} d="M16 3.13a4 4 0 0 1 0 7.75" />
        </>
      )}
      {name === 'settings' && (
        <>
          <Circle {...p} cx="12" cy="12" r="3" />
          <Path {...p} d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82 1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </>
      )}
      {name === 'plus' && <Path {...p} d="M12 5v14M5 12h14" />}
      {name === 'check' && <Path {...p} d="M20 6 9 17l-5-5" />}
      {name === 'x' && <Path {...p} d="M18 6 6 18M6 6l12 12" />}
      {name === 'chevron' && <Path {...p} d="m9 18 6-6-6-6" />}
      {name === 'grip' && (
        <>
          <Circle cx="9" cy="6" r="1.5" fill={color} stroke="none" />
          <Circle cx="15" cy="6" r="1.5" fill={color} stroke="none" />
          <Circle cx="9" cy="12" r="1.5" fill={color} stroke="none" />
          <Circle cx="15" cy="12" r="1.5" fill={color} stroke="none" />
          <Circle cx="9" cy="18" r="1.5" fill={color} stroke="none" />
          <Circle cx="15" cy="18" r="1.5" fill={color} stroke="none" />
        </>
      )}
      {name === 'back' && <Path {...p} d="m15 18-6-6 6-6" />}
      {name === 'chart' && (
        <>
          <Path {...p} d="M3 3v18h18" />
          <Path {...p} d="M18 17V9M13 17V5M8 17v-3" />
        </>
      )}
      {/* Same drawings as the desktop's lucide icons (owner, 2026-12-21): Vote, FileText. */}
      {name === 'vote' && (
        <>
          <Path {...p} d="m9 12 2 2 4-4" />
          <Path {...p} d="M5 7c0-1.1.9-2 2-2h10a2 2 0 0 1 2 2v12H5V7Z" />
          <Path {...p} d="M22 19H2" />
        </>
      )}
      {name === 'file' && (
        <>
          <Path {...p} d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
          <Path {...p} d="M14 2v4a2 2 0 0 0 2 2h4" />
          <Path {...p} d="M10 9H8M16 13H8M16 17H8" />
        </>
      )}
      {name === 'clock' && (
        <>
          <Circle {...p} cx="12" cy="12" r="9" />
          <Path {...p} d="M12 7v5l3 2" />
        </>
      )}
      {name === 'flag' && (
        <>
          <Path {...p} d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.5 2s3.5-1 4-1v13c-.5 0-1.5 1-4 1s-4.5-2-7.5-2a6 6 0 0 0-3.6 1.2" />
        </>
      )}
      {name === 'shield' && (
        <>
          <Path {...p} d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1 1 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
          <Path {...p} d="m9 12 2 2 4-4" />
        </>
      )}
      {name === 'activity' && (
        <Path {...p} d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2" />
      )}
      {name === 'bug' && (
        <>
          <Path {...p} d="m8 2 1.88 1.88" />
          <Path {...p} d="M14.12 3.88 16 2" />
          <Path {...p} d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1" />
          <Path {...p} d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6" />
          <Path {...p} d="M12 20v-9" />
          <Path {...p} d="M6.53 9C4.6 8.8 3 7.1 3 5" />
          <Path {...p} d="M6 13H2" />
          <Path {...p} d="M3 21c0-2.1 1.7-3.9 3.8-4" />
          <Path {...p} d="M20.97 5c0 2.1-1.6 3.8-3.5 4" />
          <Path {...p} d="M22 13h-4" />
          <Path {...p} d="M17.2 17c2.1.1 3.8 1.9 3.8 4" />
        </>
      )}
      {name === 'refresh' && (
        <>
          <Path {...p} d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
          <Path {...p} d="M21 3v5h-5" />
          <Path {...p} d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
          <Path {...p} d="M3 21v-5h5" />
        </>
      )}
      {name === 'eye-off' && (
        <>
          <Path {...p} d="M10.73 5.08A10.4 10.4 0 0 1 12 5c7 0 10 7 10 7a13.2 13.2 0 0 1-1.67 2.68" />
          <Path {...p} d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
          <Path {...p} d="m2 2 20 20" />
        </>
      )}
    </Svg>
  );
}

/* ------------------------------ Bottom tabs ------------------------------- */

const TABS: { key: TabName; label: string; icon: IconName; tourTab: string }[] = [
  { key: 'home', label: 'Home', icon: 'home', tourTab: 'tab-home' },
  { key: 'communities', label: 'Communities', icon: 'users', tourTab: 'tab-communities' },
  { key: 'settings', label: 'Settings', icon: 'settings', tourTab: 'tab-settings' },
];

/** A tab the "Getting around" tour can point at. */
function TourTab({ id, children }: { id: string; children: React.ReactNode }) {
  // minHeight: the tab inside is flex:1, which alone gives this wrapper no height to measure.
  return <View style={{ flex: 1, minHeight: 48 }} {...useTourTarget(id)}>{children}</View>;
}

export function TabBar() {
  const t = useTheme();
  const nav = useNav();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        backgroundColor: t.card,
        borderTopWidth: 1,
        borderTopColor: t.border,
        paddingBottom: Platform.OS === 'ios' ? 20 : 8,
        paddingTop: 6,
      }}>
      {TABS.map((tb) => {
        const active = nav.tab === tb.key;
        return (
          <TourTab key={tb.key} id={tb.tourTab}><TouchableOpacity
            accessibilityRole="tab"
            accessibilityLabel={tb.label}
            accessibilityState={{ selected: active }}
            onPress={() => nav.setTab(tb.key)}
            style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
            <Icon name={tb.icon} color={active ? t.primary : t.mutedForeground} size={22} />
            <Text style={{
              color: active ? t.primary : t.mutedForeground,
              fontSize: 12,
              fontFamily: active ? font.semi() : font.body(),
            }}>
              {tb.label}
            </Text>
          </TouchableOpacity></TourTab>
        );
      })}
    </View>
  );
}

/* ---------------------------- Fade transition ----------------------------- */

/** Fades the active screen in on key change unless the user asked the
 *  OS to reduce motion. */
export function FadeIn({ k, children }: { k: string; children: React.ReactNode }) {
  const [reduce, setReduce] = useState(false);
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (alive) setReduce(v); });
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduce);
    return () => { alive = false; sub?.remove?.(); };
  }, []);
  useEffect(() => {
    if (reduce) { opacity.setValue(1); return; }
    opacity.setValue(0);
    Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
  }, [k, reduce, opacity]);
  return <Animated.View style={{ flex: 1, opacity }}>{children}</Animated.View>;
}

/* ----------------------------- Pushed-screen ------------------------------ */

/** Header for a pushed (non-tab) screen: back button + title + logo. */
export function ScreenHeader({ title }: { title: string }) {
  const t = useTheme();
  const nav = useNav();
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: 10,
      paddingHorizontal: 12, paddingTop: Platform.OS === 'ios' ? 50 : 16, paddingBottom: 10,
      backgroundColor: t.background, borderBottomWidth: 1, borderBottomColor: t.border,
    }}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Go back"
        onPress={nav.goBack}
        style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full }}>
        <Icon name="back" color={t.foreground} />
      </TouchableOpacity>
      <Text style={{ color: t.foreground, fontSize: 17, fontFamily: font.display(), fontWeight: '700', flex: 1 }} numberOfLines={1}>
        {title}
      </Text>
      <Image
        source={require('../assets/logo-color.png')}
        style={{ width: 26, height: 26 }}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
    </View>
  );
}
