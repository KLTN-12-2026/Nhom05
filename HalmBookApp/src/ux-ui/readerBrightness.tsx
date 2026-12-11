import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const BRIGHTNESS_KEY = '@halm_reader_brightness_v1';
const MIN_BRIGHTNESS = 0.2;
const THUMB_SIZE = 18;

function clampBrightness(value: number) {
  return Math.max(MIN_BRIGHTNESS, Math.min(1, value));
}

export function useReaderBrightness() {
  const level = useRef(1);
  const changed = useRef(false);
  const [animatedLevel] = useState(() => new Animated.Value(1));
  const opacity = useMemo(() => Animated.subtract(1, animatedLevel), [animatedLevel]);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(BRIGHTNESS_KEY).then(raw => {
      if (!active || changed.current || raw === null || !Number.isFinite(Number(raw))) return;
      level.current = clampBrightness(Number(raw));
      animatedLevel.setValue(level.current);
    }).catch(() => {});
    return () => { active = false; };
  }, [animatedLevel]);

  const setLevel = useCallback((value: number) => {
    changed.current = true;
    level.current = clampBrightness(value);
    animatedLevel.setValue(level.current);
  }, [animatedLevel]);
  const saveLevel = useCallback(() => {
    void AsyncStorage.setItem(BRIGHTNESS_KEY, String(level.current)).catch(() => {});
  }, []);

  return { animatedLevel, opacity, level, setLevel, saveLevel };
}

export function ReaderBrightnessSlider({ brightness }: { brightness: ReturnType<typeof useReaderBrightness> }) {
  const { animatedLevel, level, setLevel, saveLevel } = brightness;
  const [width, setWidth] = useState(0);
  const [accessibilityLevel, setAccessibilityLevel] = useState(() => Math.round(level.current * 100));
  const originX = useRef(0);
  const dragInProgress = useRef(false);
  const travel = Math.max(0, width - THUMB_SIZE);
  const thumbX = useMemo(() => animatedLevel.interpolate({
    inputRange: [MIN_BRIGHTNESS, 1], outputRange: [0, travel], extrapolate: 'clamp',
  }), [animatedLevel, travel]);

  useEffect(() => {
    const listener = animatedLevel.addListener(({ value }) => {
      // Chỉ lần khôi phục trước thao tác kéo mới cần cập nhật mô tả tại đây.
      if (!dragInProgress.current) setAccessibilityLevel(Math.round(value * 100));
    });
    return () => animatedLevel.removeListener(listener);
  }, [animatedLevel]);

  const commit = useCallback(() => {
    dragInProgress.current = false;
    setAccessibilityLevel(Math.round(level.current * 100));
    saveLevel();
  }, [level, saveLevel]);
  const responder = useMemo(() => {
    const update = (x: number) => {
      const fraction = (x - THUMB_SIZE / 2) / travel;
      setLevel(MIN_BRIGHTNESS + fraction * (1 - MIN_BRIGHTNESS));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => travel > 0,
      onPanResponderGrant: event => {
        const { pageX, locationX } = event.nativeEvent;
        dragInProgress.current = true;
        originX.current = pageX - locationX;
        update(locationX);
      },
      onPanResponderMove: (_event, gesture) => update(gesture.moveX - originX.current),
      onPanResponderRelease: commit,
      onPanResponderTerminate: commit,
    });
  }, [commit, setLevel, travel]);

  return (
    <View {...responder.panHandlers} style={styles.target} onLayout={event => setWidth(event.nativeEvent.layout.width)}
      accessible accessibilityRole="adjustable" accessibilityLabel="Độ sáng màn đọc"
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      accessibilityValue={{ min: Math.round(MIN_BRIGHTNESS * 100), max: 100, now: accessibilityLevel }}
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName !== 'increment' && nativeEvent.actionName !== 'decrement') return;
        setLevel(level.current + (nativeEvent.actionName === 'increment' ? 0.05 : -0.05));
        commit();
      }}>
      <View pointerEvents="none" style={styles.track} />
      <Animated.View pointerEvents="none" style={[styles.thumb, { transform: [{ translateX: thumbX }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  target: { flex: 1, height: 32, justifyContent: 'center' },
  track: { marginHorizontal: THUMB_SIZE / 2, height: 6, borderRadius: 3, backgroundColor: '#D1D1D6' },
  thumb: {
    position: 'absolute', left: 0, top: (32 - THUMB_SIZE) / 2,
    width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: THUMB_SIZE / 2, backgroundColor: '#FFF',
    elevation: 2, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 4, shadowOffset: { width: 0, height: 2 },
  },
});
