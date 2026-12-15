import { memo, useState } from "react";
import { ArrowLeft, ArrowRight, Image, Mic, Music, Video } from "lucide-react";
import "./creation-home.css";

const shortcuts = [
  [Image, "图片", "帮我生成一张图片，"], [Video, "视频", "帮我制作一段视频，"],
  [Music, "音乐", "帮我创作一首音乐，"], [Mic, "语音", "帮我为这段文字配音："],
] as const;

export const HomeHeading = memo(function HomeHeading() {
  return <div className="creation-heading">
    <svg viewBox="0 0 1000 210" aria-hidden="true">
      <defs>
        <linearGradient id="ridge">
          <stop stopColor="currentColor" stopOpacity="0"/>
          <stop offset=".28" stopColor="currentColor"/>
          <stop offset=".7" stopColor="currentColor"/>
          <stop offset="1" stopColor="currentColor" stopOpacity="0"/>
        </linearGradient>
        <linearGradient id="sunrise" x2="0" y2="1">
          <stop stopColor="#d83822"/><stop offset="1" stopColor="#ff8055" stopOpacity=".06"/>
        </linearGradient>
      </defs>
      <circle cx="570" cy="85" r="59" fill="url(#sunrise)"/>
      <g fill="none" stroke="url(#ridge)" strokeWidth=".82">
        {Array.from({ length: 108 }, (_, i) => {
          const t = i / 107;
          return <path key={i} opacity={.12 + .24 * (1 - t)}
            d={`M0 ${112+56*t} C180 140 248 ${-83+265*t} 406 ${84+77*t}
              S610 ${165-72*t} 756 ${81+80*t} Q858 ${30+145*t} 1000 123`}/>;
        })}
        {Array.from({ length: 80 }, (_, i) => {
          const t = i / 79;
          return <path key={i} opacity={.52 - .45*t}
            d={`M0 145 C180 74 240 ${196-82*t} 421 ${135+43*t}
              S665 ${-14+220*t} 795 ${103+30*t} Q903 165 1000 138`}/>;
        })}
      </g>
    </svg>
    <h1>今天，想创作什么？</h1>
  </div>;
});

const collections = [
  [
    ["风的形状", "生成一张电影感摄影作品，晨光下的白色沙丘，远处一位穿红裙的女子迎风而立。保留大片天空与沙纹，横构图。", "0% 0%", "47%"],
    ["月光海岸", "制作一段夜晚海面的视频，镜头贴着水面缓慢推近，满月在深蓝色海面投下细碎银光，最后一朵浪花擦过镜头。", "33.333333333333336% 0%", "20%"],
    ["蓝调时分", "写一首适合黄昏独处时听的器乐曲。用电钢琴的七和弦开场，加入低音提琴与轻柔刷鼓，节奏松弛，结尾只留下琴音。", "66.66666666666667% 0%", "52%"],
    ["光的独白", "用温和、略带气声的纪录片旁白朗读，句间自然停顿：午后三点，阳光沿着墙面慢慢走过。我们很少察觉，一间屋子，也有自己的时间。", "100% 0%", "46%"],
  ],
  [
    ["留白之境", "生成一张横幅建筑摄影，清水混凝土大厅，斜阳穿过天窗，光影形成锐利的三角形。平视构图，保留大面积留白。", "0% 100%", "51%"],
    ["穿过沙海", "生成一段电影感短片，镜头从沙脊细纹上缓慢升起，露出远处迎风行走的红裙旅人，一镜到底，薄雾晨光。", "33.333333333333336% 100%", "54%"],
    ["日出前奏", "创作一首清晨氛围配乐，木吉他轻轻拨弦，大提琴逐渐加入，最后以明亮的钢琴和弦收束。无人声。", "66.66666666666667% 100%", "50%"],
    ["深夜电台", "用深夜电台主持人的音色配音，语速舒缓，声音亲切：这里是月光海岸。今晚，把窗户打开一点，让海风替你翻到下一页。", "100% 100%", "46%"],
  ],
] as const;

export function Inspiration({ insert }: { insert: (text: string) => void }) {
  const [page, setPage] = useState(0);
  const change = (step: number) => setPage(current => (current + step + collections.length) % collections.length);
  return <div className="creation-inspire">
    <div className="creation-modes">{shortcuts.map(([Icon, label, prompt]) =>
      <button type="button" key={label} onClick={() => insert(prompt)}><Icon size={16}/>{label}</button>)}</div>
    <div className="creation-caption">灵感选集 <i/>
      <small aria-live="polite">{page + 1} / {collections.length}</small>
      <button type="button" aria-label="上一组灵感" onClick={() => change(-1)}><ArrowLeft size={16}/></button>
      <button type="button" aria-label="下一组灵感" onClick={() => change(1)}><ArrowRight size={16}/></button>
    </div>
    <div className="creation-tiles">{shortcuts.map(([Icon, label], i) => {
      const [name, prompt, backgroundPosition, focus] = collections[page]![i]!;
      return <button type="button" key={label} title={prompt} onClick={() => insert(prompt)}>
        <i className="creation-print" aria-hidden="true" style={{ backgroundPosition, top: focus, translate: `0 -${focus}` }}/>
        <span><Icon size={14}/>{label}</span>
        <strong>{name}</strong>
      </button>;
    })}</div>
  </div>;
}
