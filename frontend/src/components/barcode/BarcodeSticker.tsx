import React, { useRef, useLayoutEffect } from 'react';
import { formatDisplayName } from '../../utils/formatters';
import {
  parseProductStyleCode,
  formatSizeAndColor,
  formatStickerRate,
  generateCode128Bars,
  GarmentStyleCode
} from '../../utils/printBarcode';

export interface BarcodeStickerProps {
  productName: string;
  styleCode?: GarmentStyleCode | 'NONE' | null;
  size?: string;
  color?: string;
  barcode: string;
  mrp: number;
  barcodeImage: string;
  labelSize?: string;
}

export const BarcodeSticker: React.FC<BarcodeStickerProps> = ({
  productName,
  styleCode,
  size,
  color,
  barcode,
  mrp,
  barcodeImage
}) => {
  const parsed = parseProductStyleCode(productName, styleCode);
  const sizeColorText = formatSizeAndColor(size, color);
  const styleCodeText = parsed.styleCode || '';
  const rateText = formatStickerRate(mrp);
  const barData = generateCode128Bars(barcode);
  const variantRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = variantRef.current;
    if (!el) return;
    el.textContent = sizeColorText;
    if (el.scrollWidth > el.clientWidth + 1 && sizeColorText.length > 3) {
      let cut = sizeColorText.length - 1;
      while (cut > 2) {
        el.textContent = `${sizeColorText.slice(0, cut)}..`;
        if (el.scrollWidth <= el.clientWidth) break;
        cut -= 1;
      }
    }
  }, [sizeColorText, styleCodeText, rateText]);

  return (
    <div 
      className="barcode-sticker-item w-[190px] h-[95px] bg-white text-black px-[5px] py-[3.5px] flex flex-col justify-between items-center text-center shadow-xs overflow-hidden select-none"
      style={{
        boxSizing: 'border-box',
        border: 'none',
        fontFamily: 'Tahoma, Verdana, Arial, sans-serif',
        fontWeight: 500
      }}
    >
      {/* 1. Product Name Only (Whole 1st Line - 14px, Weight 600, No Top Margin) */}
      <div className="w-full text-[14px] font-semibold text-black truncate leading-tight px-0.5 m-0">
        {formatDisplayName(parsed.baseName)}
      </div>

      {/* 2. Second Line: Responsive Size:Color | Short Code | Rate */}
      <div className="w-full flex items-center justify-between gap-x-1 px-0.5 my-[4.5px] text-[11px] text-black leading-tight">
        <div
          ref={variantRef}
          className="flex-initial min-w-0 text-left whitespace-nowrap overflow-hidden font-bold text-[12.5px]"
        >
          {sizeColorText}
        </div>
        {styleCodeText ? (
          <div className="shrink-0 text-center px-0.5 whitespace-nowrap font-normal text-[11px]">
            {styleCodeText}
          </div>
        ) : null}
        <div className="shrink-0 text-right text-[15px] font-bold whitespace-nowrap">
          {rateText}
        </div>
      </div>

      {/* 3. Crisp Vector SVG Barcode Bars (6mm / 20px) Anchored at Bottom & Barcode Number */}
      <div className="w-full flex flex-col justify-end items-center overflow-hidden mt-auto mb-0">
        {barData ? (
          <>
            <svg
              className="w-[94%] h-[20px] block mx-auto"
              viewBox={`0 0 ${barData.totalWidth} 100`}
              preserveAspectRatio="none"
              shapeRendering="crispEdges"
            >
              {barData.rects.map((r, i) => (
                <rect
                  key={i}
                  x={r.x}
                  y={0}
                  width={r.w}
                  height={100}
                  fill="#000000"
                  shapeRendering="crispEdges"
                />
              ))}
            </svg>
            <div className="text-[9.5px] font-medium text-black tracking-[1.2px] leading-none mt-[2px]">
              {barcode}
            </div>
          </>
        ) : barcodeImage ? (
          <img 
            src={barcodeImage} 
            alt={`Barcode ${barcode}`} 
            className="w-[96%] h-auto max-h-[50px] object-contain block mx-auto"
            style={{ imageRendering: 'pixelated' }}
          />
        ) : (
          <div className="h-[42px] flex items-center text-[10.5px] text-black font-mono font-medium">
            {barcode}
          </div>
        )}
      </div>
    </div>
  );
};


