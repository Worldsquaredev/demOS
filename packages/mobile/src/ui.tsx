/**
 * Shared primitives in the site component language
 * (demos/app/components/ui + components/ds), themed from src/theme.ts:
 *  - Card   → rounded-2xl border bg-card with the faint top highlight
 *  - Btn    → web Button variants (primary/secondary/ghost/danger), pill
 *  - Field  → bordered input, `input` border, `ring` focus
 *  - Toggle → labelled switch row
 *  - ListRow→ ds/list-row: icon chip + title + meta + trailing + chevron
 *  - Callout→ ds/callout tones (neutral/info/warning) for honest notices
 *  - StatusChip → neutral chip; the label always carries the meaning
 *  - Loading / Empty → honest states, nothing fabricated
 * Every control: accessibilityRole + Label, ≥48dp target (TOUCH).
 */
import React, { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useTheme, radius, elevation, TOUCH } from './theme';

/* ------------------------------- Typography ------------------------------- */

// Families registered by expo-font once useFonts resolves; before that
// every style falls back to the system face (never blocks render).
let fontsReady = false;
export function setFontsReady(ready: boolean) { fontsReady = ready; }

export const font = {
  body: () => (fontsReady ? 'Inter_400Regular' : undefined),
  medium: () => (fontsReady ? 'Inter_500Medium' : undefined),
  semi: () => (fontsReady ? 'Inter_600SemiBold' : undefined),
  bold: () => (fontsReady ? 'Inter_700Bold' : undefined),
  display: () => (fontsReady ? 'PlusJakartaSans_700Bold' : undefined),
  displayHeavy: () => (fontsReady ? 'PlusJakartaSans_800ExtraBold' : undefined),
};

const w = (weight: TextStyle['fontWeight']) => (fontsReady ? undefined : weight);

export type TxtVariant = 'brand' | 'h' | 'h2' | 'p' | 'note' | 'warn' | 'err' | 'label' | 'code' | 'link';

/** Text in the site scale: Plus Jakarta Sans for headings/brand, Inter body. */
export function Txt({
  variant = 'p', style, children, ...rest
}: { variant?: TxtVariant; style?: StyleProp<TextStyle>; children?: React.ReactNode } & React.ComponentProps<typeof Text>) {
  const t = useTheme();
  const st: TextStyle = (() => {
    switch (variant) {
      case 'brand': return { color: t.foreground, fontSize: 26, fontFamily: font.displayHeavy(), fontWeight: w('800') };
      case 'h': return { color: t.foreground, fontSize: 20, fontFamily: font.display(), fontWeight: w('700'), marginBottom: 10 };
      case 'h2': return { color: t.foreground, fontSize: 16, fontFamily: font.display(), fontWeight: w('700'), marginBottom: 6 };
      case 'p': return { color: t.foreground, fontSize: 15, lineHeight: 22, marginBottom: 10, fontFamily: font.body() };
      case 'note': return { color: t.mutedForeground, fontSize: 13, lineHeight: 19, marginBottom: 10, fontFamily: font.body() };
      case 'warn': return { color: t.warning, fontSize: 14, lineHeight: 20, marginBottom: 10, fontFamily: font.body() };
      case 'err': return { color: t.destructive, fontSize: 14, marginBottom: 10, fontFamily: font.body() };
      case 'label': return { color: t.mutedForeground, fontSize: 13, marginBottom: 4, fontFamily: font.medium() };
      case 'link': return { color: t.link, fontSize: 15, textDecorationLine: 'underline', textAlign: 'center', paddingVertical: 12, fontFamily: font.medium() };
      case 'code': return { color: t.foreground, fontSize: 26, fontFamily: font.bold(), fontWeight: w('700'), letterSpacing: 4, textAlign: 'center', marginVertical: 12 };
    }
  })();
  return <Text style={[st, style]} {...rest}>{children}</Text>;
}

/* --------------------------------- Card --------------------------------- */

/** Inside this provider (Settings, owner 2026-12-21) each card starts
 *  collapsed to its title bar; tapping the bar opens it. A card's title is
 *  its first \`<Txt variant="h">\`. Cards inside an open card are ordinary. */
export const CollapsibleCards = React.createContext(false);

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const collapsible = React.useContext(CollapsibleCards);
  const [open, setOpen] = useState(false);
  const box: StyleProp<ViewStyle> = [{
    backgroundColor: t.card,
    borderColor: t.border,
    borderWidth: 1,
    borderTopColor: t.scheme === 'dark' ? t.highlight : t.border,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 16,
    elevation: elevation.card,
  }, style];
  if (collapsible) {
    const kids = React.Children.toArray(children);
    const at = kids.findIndex((k) => React.isValidElement(k) && (k.props as { variant?: string }).variant === 'h');
    if (at >= 0) {
      const title = (kids[at] as React.ReactElement<{ children?: React.ReactNode }>).props.children;
      const label = typeof title === 'string' ? title : React.Children.toArray(title).filter((x) => typeof x === 'string').join('');
      return (
        <View style={[box, { paddingVertical: 4 }]}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }}
            onPress={() => setOpen((o) => !o)}
            style={{ minHeight: TOUCH + 8, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Txt variant="h" style={{ flex: 1, marginBottom: 0 }}>{title}</Txt>
            <Text style={{ color: t.mutedForeground, fontSize: 18 }}>{open ? '\u25BE' : '\u25B8'}</Text>
          </TouchableOpacity>
          {open && <CollapsibleCards.Provider value={false}>
            <View style={{ paddingBottom: 12 }}>{kids.filter((_, i) => i !== at)}</View>
          </CollapsibleCards.Provider>}
        </View>
      );
    }
  }
  return <View style={box}>{children}</View>;
}

/* --------------------------------- Button -------------------------------- */

export type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Btn({
  label, onPress, variant = 'primary', disabled, expanded, style,
}: { label: string; onPress: () => void; variant?: BtnVariant; disabled?: boolean;
  expanded?: boolean; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const bg = variant === 'primary' ? t.primary
    : variant === 'danger' ? t.destructive
    : variant === 'secondary' ? t.secondary : 'transparent';
  const fg = variant === 'primary' ? t.primaryForeground
    : variant === 'danger' ? t.destructiveForeground
    : variant === 'secondary' ? t.secondaryForeground : t.link;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, ...(expanded === undefined ? {} : { expanded }) }}
      disabled={disabled}
      onPress={onPress}
      style={[{
        backgroundColor: bg,
        borderRadius: radius.full,           // web Button shape="pill"
        borderColor: variant === 'ghost' ? t.link : 'transparent',
        borderWidth: variant === 'ghost' ? 1 : 0,
        minHeight: TOUCH,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 20,
      }, disabled && { opacity: 0.5 }, style]}>
      <Text style={{ color: fg, fontSize: 15, fontFamily: font.semi(), fontWeight: w('600') }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

/* --------------------------------- Field --------------------------------- */

export function Field({
  label, value, onChangeText, secure, placeholder, multiline, keyboardType,
}: {
  label: string; value: string; onChangeText: (t: string) => void;
  secure?: boolean; placeholder?: string; multiline?: boolean;
  keyboardType?: React.ComponentProps<typeof TextInput>['keyboardType'];
}) {
  const t = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ marginBottom: 12 }}>
      <Txt variant="label" accessibilityRole="text">{label}</Txt>
      <TextInput
        accessibilityLabel={label}
        style={{
          backgroundColor: t.scheme === 'dark' ? t.surface2 : t.card,
          borderColor: focus ? t.ring : t.input,
          borderWidth: focus ? 2 : 1,
          borderRadius: radius.sm,
          color: t.foreground,
          paddingHorizontal: 12,
          minHeight: multiline ? 96 : TOUCH,
          fontSize: 16,
          fontFamily: font.body(),
          textAlignVertical: multiline ? 'top' : 'center',
          paddingVertical: multiline ? 10 : 0,
        }}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={secure}
        keyboardType={keyboardType}
        placeholder={placeholder}
        placeholderTextColor={t.mutedForeground}
        autoCapitalize="none"
        autoCorrect={false}
        multiline={multiline}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
      />
    </View>
  );
}

/* -------------------------------- Toggle --------------------------------- */

/** Accessible switch rendered as a labelled row (48dp target). */
export function Toggle({
  label, value, onChange, hint, disabled,
}: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean }) {
  const t = useTheme();
  return (
    <TouchableOpacity
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      accessibilityHint={hint}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 12, opacity: disabled ? 0.5 : 1 }}>
      <Txt variant="p" style={{ marginBottom: 0, flexShrink: 1 }}>{label}</Txt>
      <View style={{
        width: 52, height: 30, borderRadius: radius.full,
        backgroundColor: value ? t.primary : t.muted,
        borderWidth: 1, borderColor: t.input, justifyContent: 'center', padding: 3,
      }}>
        <View style={{
          width: 22, height: 22, borderRadius: 11,
          backgroundColor: t.card,
          alignSelf: value ? 'flex-end' : 'flex-start',
        }} />
      </View>
    </TouchableOpacity>
  );
}

/* -------------------------------- ListRow -------------------------------- */

/** ds/list-row port: icon chip + title + meta + trailing/chevron in a
 *  rounded-2xl card; the whole row is the touch target (≥48dp). */
export function ListRow({
  title, meta, trailing, onPress, icon, accessibilityLabel, expanded,
}: {
  title: string; meta?: string; trailing?: React.ReactNode;
  onPress?: () => void; icon?: React.ReactNode; accessibilityLabel?: string;
  expanded?: boolean;
}) {
  const t = useTheme();
  const inner = (
    <View style={{
      backgroundColor: t.card, borderColor: t.border, borderWidth: 1,
      borderTopColor: t.scheme === 'dark' ? t.highlight : t.border,
      borderRadius: radius.lg, padding: 14, minHeight: TOUCH,
      flexDirection: 'row', alignItems: 'center', gap: 12,
      elevation: elevation.card,
    }}>
      {icon ? <View style={{
        width: 36, height: 36, borderRadius: radius.sm,
        backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center',
      }}>{icon}</View> : null}
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.foreground, fontSize: 15, fontFamily: font.semi(), fontWeight: w('600') }}>{title}</Text>
        {!!meta && <Text style={{ color: t.mutedForeground, fontSize: 13, marginTop: 2, fontFamily: font.body() }}>{meta}</Text>}
      </View>
      {trailing}
      {onPress ? <Text style={{ color: t.mutedForeground, fontSize: 18 }} accessibilityElementsHidden importantForAccessibility="no">›</Text> : null}
    </View>
  );
  if (!onPress) return <View style={{ marginBottom: 10 }}>{inner}</View>;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `${title}${meta ? `, ${meta}` : ''}`}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={{ marginBottom: 10, minHeight: TOUCH }}>
      {inner}
    </TouchableOpacity>
  );
}

/* -------------------------------- Callout -------------------------------- */

export type CalloutTone = 'neutral' | 'info' | 'warning';

/** ds/callout port — honest-limit notes, disputed results, notices. */
export function Callout({
  tone = 'neutral', title, children, style,
}: { tone?: CalloutTone; title?: string; children?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const color = tone === 'warning' ? t.warning : tone === 'info' ? t.info : t.foreground;
  return (
    <View style={[{
      backgroundColor: tone === 'neutral' ? t.surface2 : t.accent,
      borderRadius: radius.sm, padding: 12,
      borderLeftWidth: 3, borderLeftColor: color, marginBottom: 12,
    }, style]}
      accessibilityRole="text">
      {!!title && (
        <Text style={{ color, fontSize: 14, fontFamily: font.semi(), fontWeight: w('600'), marginBottom: 4 }}>
          {title}
        </Text>
      )}
      <Text style={{ color: t.foreground, fontSize: 14, lineHeight: 20, fontFamily: font.body() }}>{children}</Text>
    </View>
  );
}

/* ------------------------------- StatusChip ------------------------------- */

/** Neutral status chip (bg-muted). The label always carries the
 *  meaning — tint is decoration, never the only signal. */
export function StatusChip({
  label, tone = 'neutral',
}: { label: string; tone?: 'neutral' | 'warning' | 'info' | 'success' | 'danger' }) {
  const t = useTheme();
  const fg = tone === 'warning' ? t.warning : tone === 'info' ? t.info
    : tone === 'success' ? t.success : tone === 'danger' ? t.destructive
    : t.mutedForeground;
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={`Status: ${label}`}
      style={{
        backgroundColor: t.muted, borderRadius: radius.full,
        paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start',
      }}>
      <Text style={{ color: fg, fontSize: 12, fontFamily: font.semi(), fontWeight: w('600') }}>{label}</Text>
    </View>
  );
}

/* ----------------------------- Screen wrapper ----------------------------- */

export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (alive) setReduce(v); });
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduce);
    return () => { alive = false; sub?.remove?.(); };
  }, []);
  return reduce;
}

/** Set true while a child owns the touch stream (e.g. a ballot row
 *  being dragged) so the page scroll cannot steal the gesture. */
export const ScrollLockContext = React.createContext<(locked: boolean) => void>(() => {});

/** Shared scaffold: theme background, padded scroll, keyboard avoidance. */
export function Screen({ children, scrollRef }: { children: React.ReactNode; scrollRef?: React.RefObject<React.ComponentRef<typeof ScrollView> | null> }) {
  const t = useTheme();
  const [scrollLocked, setScrollLocked] = useState(false);
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scrollRef} scrollEnabled={!scrollLocked} contentContainerStyle={{ padding: 20, paddingTop: 24, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <ScrollLockContext.Provider value={setScrollLocked}>
          {children}
        </ScrollLockContext.Provider>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  const t = useTheme();
  return (
    <View style={{ paddingVertical: 32, alignItems: 'center' }} accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator color={t.primary} />
    </View>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <Txt variant="note" accessibilityRole="text">{children}</Txt>;
}
