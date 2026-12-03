import { useEffect, useState, type ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

/** Khoảng cách tối thiểu tới mép màn hình (điểm). */
const MARGIN = 4;
/** Ngón tay xê dịch ít hơn mức này thì tính là chạm, không phải kéo. */
const TAP_SLOP = 6;
/** Vị trí ban đầu: góc phải, ngay dưới thanh trạng thái và dãy số câu hỏi. */
const START_TOP = 92;
const START_RIGHT = 12;

type Size = { width: number; height: number };
/** Vị trí khung camera theo tỉ lệ (0..1) so với màn hình bài thi. */
export type FrameRect = { x: number; y: number; w: number; h: number };

// Lấy kiểu từ giá trị để không phụ thuộc cách React Native đặt tên kiểu giữa các phiên bản.
type PanHandle = ReturnType<typeof PanResponder.create>;
type Position = InstanceType<typeof Animated.ValueXY>;

/** Giữ vị trí khung và xử lý thao tác kéo, luôn chặn khung nằm trọn trong màn hình. */
class DragController {
  readonly position: Position;
  readonly responder: PanHandle;
  private x: number;
  private y: number;
  private startX = 0;
  private startY = 0;
  private bounds: Size = { width: 0, height: 0 };
  private size: Size = { width: 0, height: 0 };
  private onTap: () => void = () => {};
  private onPlaced: (rect: FrameRect) => void = () => {};

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
    this.position = new Animated.ValueXY({ x, y });
    this.responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        this.startX = this.x;
        this.startY = this.y;
      },
      onPanResponderMove: (_event, gesture) => this.moveTo(this.startX + gesture.dx, this.startY + gesture.dy),
      onPanResponderRelease: (_event, gesture) => {
        if (Math.abs(gesture.dx) < TAP_SLOP && Math.abs(gesture.dy) < TAP_SLOP) this.onTap();
        this.report();
      },
    });
  }

  /** Gọi khi màn hình, cỡ khung hoặc hành động chạm thay đổi. */
  configure(bounds: Size, size: Size, onTap: () => void, onPlaced: (rect: FrameRect) => void) {
    this.bounds = bounds;
    this.size = size;
    this.onTap = onTap;
    this.onPlaced = onPlaced;
    this.moveTo(this.x, this.y);
    this.report();
  }

  private report() {
    const { width, height } = this.bounds;
    if (!width || !height) return;
    this.onPlaced({ x: this.x / width, y: this.y / height, w: this.size.width / width, h: this.size.height / height });
  }

  private moveTo(x: number, y: number) {
    const clamp = (value: number, limit: number) => Math.min(Math.max(value, MARGIN), Math.max(MARGIN, limit - MARGIN));
    this.x = this.bounds.width ? clamp(x, this.bounds.width - this.size.width) : x;
    this.y = this.bounds.height ? clamp(y, this.bounds.height - this.size.height) : y;
    this.position.setValue({ x: this.x, y: this.y });
  }
}

interface Props extends Size {
  children: ReactNode;
  onTap?: () => void;
  /** Gọi khi khung đặt xong ở vị trí mới. */
  onPlaced?: (rect: FrameRect) => void;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel: string;
}

/** Khung camera nổi trên bài thi: kéo đi chỗ khác để không che câu hỏi, không cần chừa sẵn khoảng trống. */
export function DraggableCameraFrame({ width, height, onTap, onPlaced, style, accessibilityLabel, children }: Props) {
  const screen = useWindowDimensions();
  const [bounds, setBounds] = useState<Size>({ width: 0, height: 0 });
  const [drag] = useState(() => new DragController(screen.width - width - START_RIGHT, START_TOP));

  useEffect(() => {
    drag.configure(bounds, { width, height }, () => onTap?.(), (rect) => onPlaced?.(rect));
  }, [drag, bounds, width, height, onTap, onPlaced]);

  return (
    <View
      style={styles.layer}
      pointerEvents="box-none"
      onLayout={(e) => setBounds({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      <Animated.View style={[styles.frame, style, { width, height, transform: drag.position.getTranslateTransform() }]}>
        {children}
        {/* Lớp trong suốt nhận thao tác kéo/chạm, đặt trên camera để WebView không giữ mất cử chỉ. */}
        <View
          style={StyleSheet.absoluteFill}
          {...drag.responder.panHandlers}
          accessible
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          onAccessibilityTap={onTap}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100 },
  frame: { position: 'absolute', top: 0, left: 0, overflow: 'hidden', elevation: 5 },
});
