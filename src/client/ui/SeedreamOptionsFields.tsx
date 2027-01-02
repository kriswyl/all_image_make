import { isSeedream55, type SeedreamOptions } from "../../shared/seedream";
import { ParameterFields } from "./ParameterPanel";

export function SeedreamOptionsFields({ model, value, onChange, watermark, onWatermarkChange, disabled, textOnly }: {
  model: string;
  value?: SeedreamOptions;
  onChange: (options: SeedreamOptions) => void;
  watermark: boolean;
  onWatermarkChange: (watermark: boolean) => void;
  disabled?: boolean;
  textOnly?: boolean;
}) {
  const is55 = isSeedream55(model);
  const split = Boolean(value?.layerDecomposition);
  const backgroundChoices = [{ value: "", label: "默认" }, { value: "opaque", label: "不透明" }];
  if (is55 || !textOnly) backgroundChoices.push({ value: "transparent", label: "透明" });
  return <div className="parameter-panel" role="group" aria-label="豆包高级参数">
    {value ? <div className="parameter-section">
      <ParameterFields fields={[{
        kind: "select", label: "提示词优化", value: value.promptOptimization ?? "", disabled,
        options: [{ value: "", label: "默认" }, { value: "standard", label: "标准" }, ...(!is55 ? [{ value: "fast", label: "极速" }] : [])],
        onChange: promptOptimization => onChange({ ...value, promptOptimization: (promptOptimization || undefined) as SeedreamOptions["promptOptimization"] }),
      }]} />
    </div> : null}
    <div className="parameter-section">
      {value && !split ? <ParameterFields fields={[{
        kind: "select", label: "背景", value: value.background ?? "", options: backgroundChoices, disabled,
        help: is55 ? undefined : "透明背景需要一张含透明像素的 PNG 参考图。",
        onChange: choice => {
          const background = (choice || undefined) as SeedreamOptions["background"];
          onChange({ ...value, background, outputFormat: background === "transparent" ? "png" : value.outputFormat });
        },
      }]} /> : null}
      {value ? <ParameterFields fields={[{
        kind: "select", label: split ? "底图格式" : "输出格式", value: value.background === "transparent" ? "png" : value.outputFormat ?? "",
        disabled: disabled || value.background === "transparent", options: [{ value: "", label: "默认" }, { value: "png", label: "PNG" }, { value: "jpeg", label: "JPEG" }],
        onChange: outputFormat => onChange({ ...value, outputFormat: (outputFormat || undefined) as SeedreamOptions["outputFormat"] }),
      }]} /> : null}
      <ParameterFields fields={[{ kind: "switch", label: "AI 生成水印", value: watermark, onChange: onWatermarkChange, disabled }]} />
    </div>
    {value && !textOnly ? <div className="parameter-section">
      <ParameterFields fields={[{ kind: "switch", label: "图层分解", value: split, disabled,
        help: "输入一张参考图。底图和图层按实际返回张数计费。",
        onChange: layerDecomposition => onChange({
          ...value, layerDecomposition: layerDecomposition || undefined, background: undefined, maxLayerImages: undefined, textRecognition: undefined,
        }),
      }]} />
      <div className="parameter-dependent" data-open={split} inert={!split} aria-hidden={!split}>
        <div><div className="parameter-dependent-group">
          <p className="parameter-note">输入一张参考图，按返回张数计费。</p>
          {is55 ? <ParameterFields fields={[
            { kind: "number", label: "输出张数上限（含底图）", value: value.maxLayerImages, min: 2, max: 100, allowEmpty: true,
              placeholder: "30", disabled, onChange: maxLayerImages => onChange({ ...value, maxLayerImages }) },
            { kind: "switch", label: "识别文字图层（OCR）", value: value.textRecognition ?? false, disabled,
              onChange: textRecognition => onChange({ ...value, textRecognition: textRecognition || undefined }) },
          ]} /> : null}
        </div></div>
      </div>
    </div> : null}
  </div>;
}
