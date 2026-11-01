import { L, tr, type Text } from '../i18n';

/**
 * The guide in the pause menu (and on the title screen): every control, how
 * to stay alive, and how to fly and land the Criquet. Rendered from data so
 * it follows the language switch.
 */
type Block = { title: Text; keys?: [string, Text][]; paras?: Text[]; steps?: Text[] };
export type GuideTab = 'controls' | 'survival' | 'flying';

export const GUIDE_TABS: { id: GuideTab; label: Text }[] = [
  { id: 'controls', label: L('Controls', 'الأزرار') },
  { id: 'survival', label: L('Survival', 'العيشة') },
  { id: 'flying', label: L('Flying & landing', 'الطيران والنزول') },
];

const GUIDE: Record<GuideTab, Block[]> = {
  controls: [
    {
      title: L('On foot', 'على رجليك'),
      keys: [
        ['W A S D', L('move', 'تحرك')],
        ['Mouse', L('look around', 'شوف')],
        ['Shift', L('sprint (uses stamina)', 'جري (كياكل النفس)')],
        ['Space', L('jump; walking into a wall or fence, climb it and over (costs stamina)', 'نقز؛ وانت ماشي فحيط ولا سياج، طلعو ودوز من فوقو (كياكل النفس)')],
        ['C', L('crouch and sneak: quieter, harder to see', 'تكمّش وتسلّل: بلا حس وصعيب يشوفوك')],
        ['V', L('first / third person', 'الشوفة: من العينين / من اللور')],
        ['B', L('look behind (hold)', 'شوف موراك (ضغط)')],
      ],
    },
    {
      title: L('Fighting', 'القتال'),
      keys: [
        ['LMB', L('strike with the khanjar, or fire', 'ضرب بالخنجر، ولا طلق')],
        ['RMB', L('aim', 'نيشان')],
        ['R', L('reload', 'عمّر')],
        ['1 – 9', L('khanjar, rifle, pistol, musket, submachine gun, sling, shotgun, crossbow, bow', 'الخنجر، المكحلة، الفردي، البوشفر، الرشاش، المقلاع، فيزي الصيد، الأرباليط، القوس')],
        ['E', L('behind an unaware guard: silent takedown', 'من اللور على عسكري ما عاقش: طيّح بلا حس')],
      ],
    },
    {
      title: L('Items and menus', 'الحوايج والقوائم'),
      keys: [
        ['E', L('talk, search, open, pick up, ride (hold to use)', 'هضر، فتّش، حل، هز، ركب (ضغط باش تستعمل)')],
        ['Q · F · H', L('drink · eat · herbs and bandages', 'شرب · كول · العشوب والضمادة')],
        ['Tab / I', L('inventory, journal and skills', 'الشكارة، الكناش والمهارات')],
        ['K', L('crafting', 'الصنعة')],
        ['J', L('journal', 'الكناش')],
        ['M', L('map (valley or the lands)', 'الخريطة (الوادي ولا البلاد)')],
        ['Esc / P', L('pause, settings and this guide', 'وقّف، الإعدادات وهاد الدليل')],
      ],
    },
    {
      title: L('Riding and driving', 'الركوب والسياقة'),
      keys: [
        ['E', L('get on or off (near a mount, the jeep, the boat, the train, the plane)', 'طلع ولا نزل (حدا الدابة، الجيب، الفلوكة، الماشينا، الطيارة)')],
        ['W / S', L('go / brake and reverse', 'سير / فرانة ورجوع')],
        ['A / D', L('steer', 'دور')],
        ['Shift', L('gallop (the horse) or boost', 'الجري ديال العود ولا الزيادة')],
        ['Space', L('handbrake (jeep)', 'فرانة اليد (الجيب)')],
      ],
    },
    {
      title: L('In the cockpit (MS.500 Criquet)', 'فالطيارة (الكريكي)'),
      keys: [
        ['N', L('engine starter on / off', 'شعّل / طفي الموطور')],
        ['W / S', L('throttle open / close', 'زيد / نقّص الغاز')],
        ['A / D', L('rudder: steer on the ground, yaw in the air', 'الدفّة: دور فالأرض، ولوي فالسما')],
        ['← → / Num 4 6', L('ailerons: bank left / right', 'الجناحات: ميل لليسار / لليمين')],
        ['↓ / Num 5', L('stick back: nose up', 'جبد: الراس للفوق')],
        ['↑ / Num 8', L('stick forward: nose down', 'دفع: الراس للتحت')],
        ['F / R', L('flaps one notch down / up (0°, 15°, 30°, 40°)', 'الفلاپس درجة للتحت / للفوق (0°، 15°، 30°، 40°)')],
        ['T / G', L('trim nose up / nose down', 'التريم: الراس للفوق / للتحت')],
        ['Space', L('wheel brakes', 'الفرانات')],
        ['L', L('landing assist on / off', 'مساعد النزول: شعّل / طفي')],
        ['Y', L('next airstrip for the landing guide', 'المطار اللي من بعد فدليل النزول')],
      ],
    },
  ],
  survival: [
    {
      title: L('Stay alive', 'بقا حي'),
      paras: [
        L(
          'Health, stamina, hunger and thirst sit at the top left. Thirst falls fastest: drink at wells, fountains and springs (E), which also fills your guerba, and drink from the guerba on the road (Q). Bread, dates, grilled meat, khlii and tagine keep hunger away (F). Herbs and bandages heal (H). Health comes back slowly when you are fed and watered.',
          'الصحة، النفس، الجوع والعطش فوق على اليسار. العطش كيطيح بالزربة: شرب من البير، السقاية والعين (E) وعمّر القربة، وفالطريق شرب من القربة (Q). الخبز، التمر، اللحم المشوي، الخليع والطاجين كيبعدو الجوع (F). العشوب والضمادة كيداويو (H). الصحة كترجع بشوية إلا كنتي شبعان وشارب.',
        ),
      ],
    },
    {
      title: L('Gather, hunt and craft', 'جمع، صيد وصنعة'),
      paras: [
        L(
          'With an axe you fell trees for wood; with a hammer you quarry rocks for stone and lead. Deadwood, thyme and scrap lie on the ground. Hunt gazelles, hares and boars and skin them with E. Open crafting (K) to turn what you carry into bandages, ammunition, arrows, a bow, camps and more.',
          'بالشاقور كتقطع الشجر وتجيب الحطب؛ بالمطرقة كتقلع الحجر والرصاص. الحطب اليابس، الزعتر والخردة مرميين فالأرض. صيد الغزال، القنية والحلوف وسلخهم بـE. حل الصنعة (K) باش تصاوب الضمادة، القرطاس، النبال، القوس، الخيمة وبزاف.',
        ),
      ],
    },
    {
      title: L('Trade and rest', 'التجارة والراحة'),
      paras: [
        L(
          'Grocers and traders in the villages buy and sell for francs; nomad smugglers deal in arms. Sleep in the hideout, a cave, a shrine or your own camp to pass the night (not while they hunt you). The game saves itself every minute and when you pause.',
          'البقالة والتجار فالدواور كيبيعو وكيشريو بالفرنك؛ الرحّالة المهربين كيبيعو السلاح. نعس فالمخبأ، فالغار، فالضريح ولا فالخيمة ديالك باش تفوت الليل (ماشي وهوما كيقلبو عليك). اللعبة كتسجّل راسها كل دقيقة وملي كتوقّف.',
        ),
      ],
    },
    {
      title: L('Stealth', 'التسلّل'),
      paras: [
        L(
          'The badge at the top right shows whether the French have seen you. Crouch in the shade of trees, cactus and scrub to hide; shots and sprinting carry far. Break line of sight and they lose you. A takedown from behind is silent.',
          'العلامة فوق على اليمين كتبين واش شافوك الفرانساويين. تكمّش فظل الشجر، الهندية والشطب باش تخبّى؛ القرطاس والجري كيتسمعو بعيد. غبر من قدامهم ويضيّعو الأثر. الطيّحة من اللور بلا حس.',
        ),
      ],
    },
    {
      title: L('The lands beyond the passes', 'البلاد اللي مور الثنايا'),
      paras: [
        L(
          'Three passes cross the mountains around the valley. Beyond them the lands go on for kilometres: villages with a well and a grocer, ruined ksour with arms chests, shrines, nomad camps, springs and caves. Each place you find shows on the map (M, then The lands) and gives experience.',
          'كاينين تلاتة ثنايا فالجبال اللي دايرين بالوادي. من موراهم البلاد كتمشي كيلومترات: دواور فيها بير وبقال، قصور خاوية فيها صناديق السلاح، أضرحة، خيام الرحّالة، عيون وغيران. كل بلاصة كتلقاها كتبان فالخريطة (M، من بعد البلاد) وكتعطيك الخبرة.',
        ),
      ],
    },
  ],
  flying: [
    {
      title: L('Take-off', 'الطلوع'),
      steps: [
        L('Sit in the plane (E) and press N: the starter turns the engine over.', 'طلع للطيارة (E) وورك N: الموطور كيدور.'),
        L('Flaps one notch (F, 15°) and line up along the strip with A / D.', 'الفلاپس درجة وحدة (F، 15°) وحط الطيارة على طول المطار بـA / D.'),
        L('Full throttle (hold W). Past 40 km/h push the stick forward (↑) to lift the tail.', 'الغاز كامل (ضغط W). من 40 كم/س دفع (↑) باش يطلع الذيل.'),
        L('At 60 km/h pull back (↓): she lifts off. Climb at 90–110 km/h, then flaps up (R).', 'فـ60 كم/س جبد (↓): كتطير. طلع بـ90–110 كم/س، ومن بعد هز الفلاپس (R).'),
      ],
    },
    {
      title: L('Flying and finding your way', 'الطيران والطريق'),
      paras: [
        L(
          'Bank with the ailerons to turn and hold a little back stick in the turn. Pitch sets your speed, throttle sets your climb. Trim (T / G) takes the load off the stick. Below 70 km/h clean (51 km/h with full flaps) the wing stalls: nose down and add power. Heading is in the gauges: 000 north, 090 east, 180 south, 270 west.',
          'ميل بالجناحات باش تدور وجبد شوية فالدورة. الراس كيحدد السرعة، والغاز كيحدد الطلوع. التريم (T / G) كيخفف عليك اليد. تحت 70 كم/س بلا فلاپس (51 كم/س بالفلاپس كاملين) الجناح كيطيح: نزّل الراس وزيد الغاز. الاتجاه فالعدادات: 000 الشمال، 090 الشرق، 180 الجنوب، 270 الغرب.',
        ),
        L(
          'The landing guide on the right always points at an airstrip: its name and runway number, distance, the heading to fly and how far to turn. Y picks another strip. A blinking TERRAIN AHEAD means ground in your path within seconds: climb.',
          'دليل النزول على اليمين ديما كيوري مطار: السمية ونمرة المدرج، البعد، الاتجاه اللي خاصك والدورة. Y كيختار مطار آخر. إلا بان «الأرض قدامك» كيرمش، راه الأرض فطريقك: طلع دغيا.',
        ),
      ],
    },
    {
      title: L('Landing', 'النزول'),
      steps: [
        L('Fly to the start of the approach (the guide says when you are lined up), about 1 km out and 100 m up.', 'سير لبداية النزول (الدليل كيقولك ملي تكون مقابل)، تقريبا 1 كم بعيد و100 م علو.'),
        L('Slow to 90 km/h and lower the flaps step by step to 40° (F three times).', 'نقّص لـ90 كم/س ونزّل الفلاپس درجة بدرجة حتى لـ40° (F تلاتة د المرات).'),
        L('Follow the glowing markers down the glide path at 60–75 km/h, sinking 2–3 m/s.', 'تبع العلامات اللي كيضويو على طريق النزول بـ60–75 كم/س، وانت هابط 2–3 م/ث.'),
        L('Lights beside the runway: two white and two red means on the path; more white is too high, more red is too low.', 'الضو حدا المدرج: جوج بيض وجوج حمر يعني مزيان؛ البيض كثار يعني عالي بزاف، الحمر كثار يعني هابط بزاف.'),
        L('Wings level over the threshold. At a few metres close the throttle (S) and pull gently back to flare.', 'الجناحات مستويين فوق بداية المدرج. فشي متر ولا جوج سد الغاز (S) وجبد بشوية.'),
        L('On the ground: brake with Space, stick back so she does not nose over.', 'فالأرض: فرانة بـSpace، وجبد اليد باش ما تنقلبش على راسها.'),
      ],
    },
    {
      title: L('Landing assist (L)', 'مساعد النزول (L)'),
      paras: [
        L(
          'Press L to let the assist fly the approach to the strip in the guide: it lines up, slows down, lowers the flaps, follows the glide path, flares and brakes. Touch any control and you fly that part yourself; let go and the assist takes it back. Press L again to switch it off.',
          'ورك L وخلي المساعد يطيّر النزول للمطار اللي فالدليل: كيقابل المدرج، كينقّص السرعة، كينزّل الفلاپس، كيتبع طريق النزول، كيرطّب الهبطة وكيفرني. إلا قيستي شي زر كتسوق داك الجزء براسك؛ طلقو والمساعد كيرجع ياخدو. ورك L مرة أخرى باش تطفيه.',
        ),
        L(
          'A hard landing breaks her: touching down sinking faster than 4 m/s, with the wings banked, nose first or on rough slopes is a crash.',
          'النزلة القاصحة كتهرّسها: إلا هبطتي بأكثر من 4 م/ث، ولا الجناحات مايلين، ولا بالراس، ولا فأرض مايلة، راه حادثة.',
        ),
      ],
    },
  ],
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

/** The guide's tabs and the chosen tab's content as HTML. */
export function guideHtml(tab: GuideTab): { tabs: string; body: string } {
  const tabs = GUIDE_TABS.map((t) => `<button type="button" class="tab${t.id === tab ? ' active' : ''}" data-guide="${t.id}">${esc(tr(t.label))}</button>`).join('');
  const body = GUIDE[tab]
    .map((b) => {
      let html = `<h3>${esc(tr(b.title))}</h3>`;
      if (b.keys) html += `<dl class="guide-keys">${b.keys.map(([k, v]) => `<dt><kbd>${esc(k)}</kbd></dt><dd>${esc(tr(v))}</dd>`).join('')}</dl>`;
      if (b.steps) html += `<ol class="guide-steps">${b.steps.map((s) => `<li>${esc(tr(s))}</li>`).join('')}</ol>`;
      if (b.paras) html += b.paras.map((p) => `<p>${esc(tr(p))}</p>`).join('');
      return `<section class="guide-block">${html}</section>`;
    })
    .join('');
  return { tabs, body };
}
