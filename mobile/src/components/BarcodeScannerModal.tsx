import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { X, ScanBarcode, Zap } from 'lucide-react-native';

interface BarcodeScannerModalProps {
  visible: boolean;
  title?: string;
  subtitle?: string;
  onScanned: (code: string) => void;
  onClose: () => void;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  visible,
  title = 'Scan Barcode',
  subtitle = 'Point camera at item barcode or Dolly 890 label',
  onScanned,
  onClose,
}) => {
  const [permission, requestPermission] = useCameraPermissions();
  const [locked, setLocked] = useState(false);
  const [torch, setTorch] = useState(false);

  useEffect(() => {
    if (visible) {
      setLocked(false);
      if (!permission?.granted) {
        requestPermission().catch(() => {});
      }
    } else {
      setTorch(false);
    }
  }, [visible]);

  const handleScan = ({ data }: { data: string }) => {
    if (locked || !data) return;
    const clean = data.trim();
    if (!clean) return;
    setLocked(true);
    onScanned(clean);
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.titleWrap}>
            <ScanBarcode size={20} color="#EC4899" />
            <View style={{ marginLeft: 10 }}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.subtitle}>{subtitle}</Text>
            </View>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={[styles.iconBtn, torch && styles.iconBtnActive]}
              onPress={() => setTorch((t) => !t)}
            >
              <Zap size={18} color={torch ? '#FBBF24' : '#ffffff'} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.iconBtn} onPress={onClose}>
              <X size={20} color="#ffffff" />
            </TouchableOpacity>
          </View>
        </View>

        {!permission ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color="#EC4899" />
          </View>
        ) : !permission.granted ? (
          <View style={styles.center}>
            <Text style={styles.permText}>Camera permission is needed to scan barcodes.</Text>
            <TouchableOpacity style={styles.permBtn} onPress={() => requestPermission()}>
              <Text style={styles.permBtnText}>Allow Camera</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.cameraWrap}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              enableTorch={torch}
              barcodeScannerSettings={{
                barcodeTypes: [
                  'code128',
                  'ean13',
                  'ean8',
                  'upc_a',
                  'upc_e',
                  'code39',
                  'code93',
                  'itf14',
                  'qr',
                ],
              }}
              onBarcodeScanned={locked ? undefined : handleScan}
            />
            <View style={styles.overlay}>
              <View style={styles.reticle}>
                <View style={[styles.corner, styles.tl]} />
                <View style={[styles.corner, styles.tr]} />
                <View style={[styles.corner, styles.bl]} />
                <View style={[styles.corner, styles.br]} />
              </View>
              <Text style={styles.hint}>Align barcode inside the frame</Text>
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#020617' },
  header: {
    paddingTop: 48,
    paddingBottom: 14,
    paddingHorizontal: 16,
    backgroundColor: '#0F172A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  titleWrap: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  title: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
  subtitle: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnActive: { backgroundColor: '#334155', borderWidth: 1, borderColor: '#FBBF24' },
  cameraWrap: { flex: 1, position: 'relative' },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(2, 6, 23, 0.35)',
  },
  reticle: {
    width: 260,
    height: 150,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    backgroundColor: 'transparent',
  },
  corner: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderColor: '#EC4899',
  },
  tl: { top: -2, left: -2, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 12 },
  tr: { top: -2, right: -2, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 12 },
  bl: { bottom: -2, left: -2, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 12 },
  br: { bottom: -2, right: -2, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 12 },
  hint: {
    marginTop: 18,
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '700',
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  permText: { color: '#E2E8F0', fontSize: 14, textAlign: 'center', marginBottom: 14 },
  permBtn: {
    backgroundColor: '#DB2777',
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 12,
  },
  permBtnText: { color: '#ffffff', fontWeight: '800', fontSize: 13 },
});
