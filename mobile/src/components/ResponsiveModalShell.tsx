import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Keyboard,
  Dimensions,
  LayoutAnimation,
  Platform,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';

interface ResponsiveModalShellProps {
  visible: boolean;
  onClose: () => void;
  cardStyle?: any;
  children: React.ReactNode;
}

/**
 * Full-screen responsive bottom-sheet modal shell that covers status & navigation bars
 * cleanly and smoothly animates sheet position without white background flash or lag.
 */
export const ResponsiveModalShell: React.FC<ResponsiveModalShellProps> = ({
  visible,
  onClose,
  cardStyle,
  children,
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [windowHeight, setWindowHeight] = useState(Dimensions.get('window').height);

  useEffect(() => {
    const animateSmooth = () => {
      LayoutAnimation.configureNext({
        duration: 180,
        update: { type: LayoutAnimation.Types.easeInEaseOut },
      });
    };

    const subShow = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        animateSmooth();
        setKeyboardHeight(e.endCoordinates?.height || 0);
      }
    );
    const subHide = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        animateSmooth();
        setKeyboardHeight(0);
      }
    );
    const subDim = Dimensions.addEventListener(
      'change',
      ({ window }: { window: { height: number } }) => {
        setWindowHeight(window.height);
      }
    );
    return () => {
      subShow.remove();
      subHide.remove();
      subDim.remove();
    };
  }, []);

  useEffect(() => {
    if (!visible) setKeyboardHeight(0);
  }, [visible]);

  const maxSheetHeight = Math.max(
    280,
    Math.floor(windowHeight * 0.88) - (keyboardHeight > 0 ? Math.min(keyboardHeight * 0.35, 160) : 0)
  );

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      hardwareAccelerated
      statusBarTranslucent
      navigationBarTranslucent
      backdropColor="rgba(2, 6, 23, 0.74)"
      presentationStyle="overFullScreen"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.backdrop,
          { paddingBottom: keyboardHeight > 0 ? keyboardHeight : 0 },
        ]}
      >
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.card,
              borderColor: colors.cardBorder,
              borderTopWidth: 1,
              maxHeight: maxSheetHeight,
              paddingBottom: keyboardHeight > 0 ? 6 : Math.max(insets.bottom + 10, 16),
            },
            cardStyle,
          ]}
        >
          {children}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.74)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: 'hidden',
    width: '100%',
  },
});
