import { memo } from "react";
import { ArrowUpRight } from "lucide-react";
import "./creation-home.css";

/**
 * 首页页眉：克制的居中标题与一句说明，界面本身不抢戏，
 * 色彩和质感全部留给下方的灵感作品图——参考 OpenAI / Krea / Sora 的首页做法。
 */
export const HomeHeading = memo(function HomeHeading() {
  return <div className="creation-heading">
    <h1>今天，想创作什么？</h1>
    <p className="creation-sub">从一句话开始，让画面、影像与声音自然成形。</p>
  </div>;
});

/** 八张电影感摄影作品一次铺开：海岸、盐湖、沙漠、爵士吧、建筑、沙丘、温室、雨夜混排 */
const works = [
  ["风的形状", "生成一张电影感摄影作品：金色黄昏下的白色海崖，穿红色风衣的女子迎风而立，衣摆与长发被海风吹起，远处是翻涌的碧海与戏剧性的云层，竖构图。", "/inspiration/insp-01-coast.webp"],
  ["月光海岸", "制作一段夜晚盐湖的镜头：一轮巨大满月升起在镜面般的浅水上，月光倒影完整对称，一叶挂着暖灯的小舟缓缓划过，深靛蓝与银色，长镜头缓慢推进。", "/inspiration/insp-02-moon.webp"],
  ["赤丘之境", "生成一张电影感摄影作品：蓝调时刻的荒漠里矗立着巨大的浅色砂岩拱门，身穿飘逸红裙的女子背对镜头走向拱门，长裙拖过沙丘，冷蓝与暖红对比，竖构图。", "/inspiration/insp-03-arch.webp"],
  ["午夜独奏", "用低沉慵懒的深夜爵士电台主持人音色朗读，背景有隐约的钢琴：现在是凌晨一点，雨还在下。把灯调暗一点，让这支曲子陪你坐到天亮。", "/inspiration/insp-04-jazz.webp"],
  ["留白之境", "生成一张极简建筑摄影：纯白清水混凝土展厅里，一道锐利的天光斜切过旋转楼梯，大面积留白，安静而克制，方构图。", "/inspiration/insp-05-void.webp"],
  ["穿过沙海", "生成一段航拍短片：夕阳下的橙色巨型沙丘，一列驼队沿着刀锋般的沙脊缓缓行进，长影在沙面上拉出深色条纹，镜头跟随驼队平移，暖调。", "/inspiration/insp-06-dunes.webp"],
  ["日出前奏", "创作一首清晨氛围配乐，木吉他泛音与弦乐铺底，像阳光穿过玻璃温室照在露珠上，轻盈明亮，无人声。", "/inspiration/insp-07-greenhouse.webp"],
  ["深夜电台", "用深夜电台主持人的音色配音，语速舒缓，声音亲切，背景有细雨的沙沙声：这里是深夜电台。窗外霓虹倒映在雨里，今晚，我们聊聊那些走散的人。", "/inspiration/insp-08-neon.webp"],
] as const;

export function Inspiration({ insert }: { insert: (text: string) => void }) {
  return <div className="creation-inspire">
    <div className="creation-tiles">{works.map(([name, prompt, cover], i) =>
      <button type="button" key={name} data-prompt={prompt} aria-label={`使用灵感：${name}`} className={`fold-card fold-card-${i}`} onClick={() => insert(prompt)}>
        <span className="fold-sheet">
          <img src={cover} alt="" loading="lazy" draggable={false}/>
          <span className="fold-use"><ArrowUpRight size={15}/></span>
        </span>
      </button>,
    )}</div>
  </div>;
}
