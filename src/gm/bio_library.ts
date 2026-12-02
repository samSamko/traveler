import type { Character, CharacterBioBeat, ClassId } from '../types.ts';
import { rollDie } from '../dice.ts';
import {
  formatBrokenBodyClause,
  formatOriginSentence,
  formatTerribleTrait,
  stripOriginPrefix,
  toThirdPersonSentence,
} from './prose.ts';

interface ClassBioBeat {
  vocation: string;
  bearing: string;
}

interface TerribleTraitBeat {
  clause: string;
  reputation: string;
}

const CLASS_BIO_BEATS: Record<ClassId, ClassBioBeat> = {
  classless: {
    vocation:
      '{name} wears no guild badge and answers to no banner, having lasted this long on stubbornness, scavenged iron, and whatever dirty work still paid before sundown. They learned early that titles rot faster than boot leather when the winter mud turns deep.',
    bearing:
      'No order or lord ever claimed {name}, and nothing in their stance asks for permission. They move along sunken roads like someone who already measured the ditch and decided to keep walking anyway.',
  },
  fanged_deserter: {
    vocation:
      '{name} once marched in bloodied ranks until hunger and battlefield madness turned every oath to ash. By the time they slipped the campfires for good, they had learned to rely on iron and their own teeth with equal savagery.',
    bearing:
      'The old soldierly stiffness never quite left {name}\'s shoulders, though the wild glint behind their eyes belongs to a hound that chewed through its chain. Even at rest their weight stays balanced on the balls of their feet, ready to lunge or bolt.',
  },
  gutterborn_scum: {
    vocation:
      '{name} grew up in stinking storm-drains and gallows-shadowed alleys where mercy was just a slower way to starve. Every lock, loose cobblestone, and careless purse taught them a craft no respectable master would ever admit to teaching.',
    bearing:
      'Even in open country {name} moves like a rat skirting a butcher\'s wall, eyes already weighing every exit, shadow, and heavy belt. They never sit with their back to a doorway if a corner wall is free.',
  },
  esoteric_hermit: {
    vocation:
      '{name} spent bitter seasons among damp caves and crooked star-charts, straining their eyes over truths mortals were meant to leave buried under stone. Years of cold silence hollowed out ordinary appetites and replaced them with stranger hungers.',
    bearing:
      '{name} still carries the hush of an empty cell around them, speaking as though half their attention listens to something humming behind the sky. Strangers often feel watched by something standing an inch behind {name}\'s shoulder.',
  },
  wretched_royalty: {
    vocation:
      '{name} still holds the rigid, ruined posture of high blood, though soot, rain, and moths devoured the last of their velvet years ago. What remains is a brittle pride that refuses to kneel even when their pockets hold nothing but lint and cold copper.',
    bearing:
      'Even dressed in trail-stained wool, {name} cannot hide the sharp hauteur of someone raised to give orders rather than beg for dry bread. Their chin lifts automatically whenever a peasant or guard tries to look them down.',
  },
  heretical_priest: {
    vocation:
      '{name} was cast out from incense and pewter for whispering prayers backwards beneath stone arches where the Two-Headed Basilisk never blinks. Stripped of parish and robe, they kept the forbidden cadence and carried it straight into the gutter.',
    bearing:
      'Old liturgical rhythm still clings to {name}\'s voice, twisted into quiet blasphemies muttered whenever a lantern gutters low. Even apostates lower their eyes when {name} begins reciting from memory in the dark.',
  },
  occult_herbmaster: {
    vocation:
      '{name} reeks perpetually of boiled nightshade, cracked apothecary glass, and graveyard fungus harvested by cold lanternlight. Years spent coaxing poultices and venoms from the same wet soil left them equally comfortable healing a wound or turning it black.',
    bearing:
      'Stained fingertips and a faint tang of bitter roots follow {name} everywhere, betraying a life lived beside simmering flasks and mouldering roots. They sniff unfamiliar air the way hounds test wind before crossing a ridge.',
  },
};

const CLASSLESS_ORIGINS: string[] = [
  'Their earliest years vanished beneath burnt parishes and nameless ditches, leaving only a drifter who knows the price of every mile. By the time their voice broke, they had already buried everyone who knew their childhood name.',
  'No parish register remembers {name}\'s birth, and no village elder would admit to raising them. Their earliest memories begin in mud-rutted lanes where travelers vanished faster than winter firewood.',
  'Whatever hamlet first sheltered {name} sank into famine or ash long ago, turning them loose onto the sunken roads with a dull knife and borrowed boots. They learned geography from gallows posts and toll-stones rather than maps.',
];

const ORIGIN_BIO_BEATS: Record<string, string> = {
  // Fanged Deserter
  'A burnt-black building in Sarkash. Your home?':
    'Their oldest memory is wet smoke hanging over a charred timber frame deep in Sarkash, though they can no longer swear whether they lived inside it or helped set the thatch alight. Before they grew tall enough to wield a spear, the creeping forest had already swallowed the ashes.',
  'A derelict rotting ship rolling endlessly across a grey sea.':
    'They first learned to keep their footing on the slick, rotting planks of a derelict hulk rolling endlessly across a colourless sea. The creak of swollen timber and the stink of dead brine still return to them whenever rain hammers a cellar roof.',
  'A brothel in Schleswig. Quite a friendly environment.':
    'They grew up among warm tallow, cheap wine, and loud laughter inside a Schleswig brothel, the closest thing to kindness this world ever offered them. When the doors finally barred against the famine outside, they already knew how to read a room faster than any captain.',
  'Sleeping with dogs in the corner of an inn, waiting for someone to return.':
    'Their childhood passed curled beside flea-bitten hounds in a smoky inn corner, watching a heavy oak doorway for someone who never came back. By the time the innkeeper kicked them into the snow, they trusted mongrel teeth more than human promises.',
  'Following an army in eastern Wästland.':
    'They came of age trailing baggage wagons and mud-splattered columns across eastern Wästland, scavenging soup bones and dull iron from every fresh battlefield. Marching taught them how cheaply flesh is spent when lords quarrel over mud.',
  'Suckling a wolf in the wild of Bergen Chrypt.':
    'Before they ever heard a human hymn, they survived the freezing crags of Bergen Chrypt pressed against a she-wolf\'s ribs. Even now, raw frost feels less treacherous to them than a crowded tavern hall.',

  // Gutterborn Scum
  'Dumped onto a moving shit-cart still in your birth caul.':
    'Their life began unceremoniously on the back of a rattling night-soil cart, still tangled in a birth caul and left for the crows. Surviving that first morning taught them all they ever needed to know about luck.',
  'Mother hanged from a tree outside of Galgenbeck, you fell from the corpse.':
    'They entered the world beneath a swinging noose outside Galgenbeck\'s walls, dropping straight from a hanged woman\'s skirts into the roadside mud. The crows gathered first, and only a passing ragpicker\'s curiosity kept them breathing.',
  'Raised by rats in the gutters of Grift.':
    'The slick stone drains beneath Grift were their nursery, where they fought fat wharf-rats for soggy crusts before they could properly stand. Darkness and sewage never frightened them the way open daylight still does.',
  'Kicked and beaten beneath a baker\'s table in Schleswig.':
    'Their earliest lessons came from flour-dusted boots kicking them beneath a Schleswig baker\'s table whenever a loaf went missing. They learned to snatch food without making a sound and to bolt before the poker left the hearth.',
  'Escaped the Tvelandian orphanarium.':
    'They slipped over the rusted iron spikes of the Tvelandian orphanarium one freezing night, leaving bruised keepers and locked dormitories behind in the sleet. Since then, any barred window makes their fingers itch for a prybar.',
  'Educated by outlaws in a hovel south of Alliáns.':
    'Cutthroats huddled in a wind-scoured hovel south of Alliáns taught them how to palm a coin, slip a latch, and hold their breath in the dark. The gang hung one by one, leaving {name} with their tricks and none of their loyalties.',

  // Esoteric Hermit
  'Awakening, adult, in a ritual circle underneath the northern bridge to Grift.':
    'They have no childhood to speak of — only the cold shock of waking full-grown inside a chalk-ringed circle beneath the northern bridge to Grift. Their fingernails were packed with candle wax and their tongue tasted of copper, yet nobody waited on the riverbank to explain.',
  'Wandered, memoryless, from the mouth of a cavern at the cliffs of Terion.':
    'They stumbled out of a sea-carved cavern at the cliffs of Terion with an empty memory and salt crusted into their eyebrows. Behind them, only gulls and crashing surf answered when they called out for their own name.',
  'Single child survivor of an incident in the Valley of the Unfortunate Undead.':
    'They walked out of the Valley of the Unfortunate Undead as the lone child survivor of a catastrophe nobody else lived to name. Ash still seems to cling to their memory whenever the wind blows from the low hills.',
  'Dying of plague in a Bergen Chrypt hovel, you touched something from outside.':
    'Half-dead from plague inside a freezing Bergen Chrypt hovel, they reached into the fever-dark and brushed something vast that did not belong to this world. The boils receded by morning, leaving behind a quiet certainty that the sky is thinner than stone.',
  'An average individual until you encountered something in a dim glade in Sarkash.':
    'They led an utterly ordinary life until one dusk in a dim Sarkash glade, when whatever met them between the crooked trunks hollowed out the person they used to be. They walked back to the road carrying silence like a heavy coat.',
  'Raised on a lonely island in Lake Onda. No one else has ever heard of it.':
    'They swear they were raised on a quiet, mist-wrapped islet in Lake Onda that appears on no chart and lives in no sailor\'s memory. Whenever ferrymen laugh at the claim, {name} simply stares across the black water and says nothing.',

  // Wretched Royalty
  'Your Wästland palace was reduced to rubble.':
    'Their birthright ended the night their family\'s Wästland palace collapsed into smoking stone and splintered tapestries. By sunrise, the servants had already pried the silver hinges off the gates and vanished down the valley.',
  'Your caravan kingdom of Tveland fell into penury.':
    'The gilded wagons of their Tveland caravan-kingdom rotted down to unpaid debts and splintered axles, leaving only an empty title behind. Creditors stripped the silk awnings and left {name} with a signet ring nobody would pawn.',
  'King Fathmu IX\'s brother Zigmund, your father, was murdered.':
    'When Zigmund — brother to King Fathmu IX and {name}\'s own father — was cut down in cold blood, every court door slammed shut overnight. Cousins who once toasted their name suddenly forgot how to recognize their face.',
  'The southern empire of Südglans sank into the sea.':
    'The southern empire of Südglans slipped beneath black waves, stranding {name} far from home with nothing left of their lineage but salt-stained pride. Every harbour rumor only confirms that nothing worth claiming still breaks the surface.',
  'Anthelia demanded a gift of noble blood.':
    'Their fall began the winter Blood-Countess Anthelia sent word demanding a tithe of noble blood, forcing {name} to flee before the black sleds arrived. Running saved their veins, yet stripped away every estate and protector they possessed.',
  'Two young princes were kidnapped west of Bergen Chrypt.':
    'After two young princes vanished west of Bergen Chrypt, suspicion and whispered treason tore their house apart from the inside. Before the inquisitors finished sharpening their pens, {name} was already riding south without an escort.',

  // Heretical Priest
  'Galgenbeck, near the cathedral of the Two-Headed Basilisks.':
    'They first learned scripture in the damp shadows of Galgenbeck, close enough to hear the cathedral bells of the Two-Headed Basilisks rattle the shutters. Years of breathing incense and watching inquisitors burn beggars soured their faith into something jagged.',
  'Massacred Alliáns cult, sole survivor.':
    'They crawled out from beneath butchered robes as the sole survivor of a secret Alliáns cult put to the sword before dawn. The smoke of that cellar still rises in their dreams whenever anyone lights tallow in a closed room.',
  'The crypts of Grift.':
    'Their calling took root in the salt-sweating crypts beneath Grift, where sermons were whispered to bone-boxes instead of living congregations. The dead proved better listeners than bishops, though their answers were harder to forget.',
  'Temple ruins in the Valley of the Unfortunate Undead.':
    'They took their crooked vows inside toppled temple ruins in the Valley of the Unfortunate Undead, with only restless dust to witness the oath. No orthodox priest would ever bless what they learned beneath those cracked lintels.',
  'One of the many Graven-Tosk thief-tunnels.':
    'They learned their outlawed litanies by rushlight in the narrow thief-tunnels honeycombing Graven-Tosk\'s graves. Above them shovels scraped and mourners wept, while below they copied banned verses onto scraps of shroud linen.',
  'Secret Bergen Chrypt church.':
    'They served a hidden mountain chapel tucked deep in Bergen Chrypt until the congregation scattered and the roof gave way to black ice. They walked down the ridge carrying a cracked censer and a head full of forbidden psalms.',

  // Occult Herbmaster
  'Calm isolation in the Sarkash dark.':
    'They grew up in hush and moss-light deep inside Sarkash, learning every pale root and choking spore in calm isolation far from city walls. When the trees finally forced them onto the roads, human towns smelled far fouler than the bog.',
  'The illegal midnight markets of Schleswig.':
    'They cut their teeth bartering dried nightshade and unmarked phials in the lantern-lit midnight markets of Schleswig. Every buyer taught them a new poison, and every watch-raid taught them how fast to pack a satchel.',
  'The heretic isle of Crëlut, two nautical miles east of Grift.':
    'Their youth was spent gathering salt-stunted herbs on the heretic isle of Crëlut, two cold leagues off Grift\'s coast. Only smugglers and outcasts ever moored there, trading bone-ash and sea-weed for quiet remedies.',
  'The old frozen ruins not far from Alliáns.':
    'They learned distillation among frost-split ruins outside Alliáns, coaxing sharp tinctures from lichens that only bloom in bitter cold. Thin air and cracked retorts left their knuckles permanently scarred by acid and frostbite.',
  'A little witches cottage in Galgenbeck.':
    'They were raised beneath drying bundles of mugwort and bone-charms in a cramped witch\'s cottage tucked into Galgenbeck\'s back lanes. Neighbours cursed the chimney smoke by day and knocked quietly at the back door after midnight.',
  'The ruins of the Shadow King\'s manse, thick with memories of mushrooms and smoke.':
    'Their earliest days smelled of cellar-mushrooms and sour hearth-smoke inside the crumbling outbuildings of the Shadow King\'s manse. Even now, damp stone and glowing fungal caps feel more like shelter than any tavern bed.',
};

const TERRIBLE_TRAIT_BEATS: Record<string, TerribleTraitBeat> = {
  'Endlessly aggravated': {
    clause: 'constantly simmering with hair-trigger irritation',
    reputation: 'Even a quiet meal turns sour around {name}, whose jaw stays clenched in permanent, simmering aggravation.',
  },
  'Inferiority complex': {
    clause: 'quietly convinced everyone else is measuring them and finding them lacking',
    reputation: 'Every sideways glance stings {name}, who carries a raw, gnawing certainty of being smaller than everyone else in the room.',
  },
  'Problems with authority': {
    clause: 'instinctively bristling the moment anyone gives an order',
    reputation: 'Sergeants, priests, and bailiffs all learn the same lesson about {name} — give an order and expect teeth in return.',
  },
  'Loud mouth': {
    clause: 'incapable of keeping a sharp thought behind closed teeth',
    reputation: 'Silence never survives long beside {name}, whose big mouth usually announces their arrival two corridors ahead.',
  },
  Cruel: {
    clause: 'taking a cold, lingering pleasure in seeing weaker things squirm',
    reputation: 'Camp followers give {name} a wide berth, remembering the quiet cruelty that surfaces whenever they hold the upper hand.',
  },
  Egocentric: {
    clause: 'measuring every disaster solely by how it inconveniences them',
    reputation: 'The sky could split in half and {name} would still complain about the soot ruining their own collar.',
  },
  Nihilistic: {
    clause: 'treating survival and ruin with the same hollow shrug',
    reputation: 'Nothing rattles {name} for long, mostly because they stopped believing anything beneath this sky was worth saving.',
  },
  'Prone to substance abuse': {
    clause: 'always reaching for bottle, pipe, or bitter tincture to blunt the hours',
    reputation: 'Whenever coin touches {name}\'s palm, half of it vanishes into whatever cheap spirit or numbing leaf burns fastest.',
  },
  Conflicted: {
    clause: 'forever second-guessing their own motives mid-stride',
    reputation: 'Even allies struggle to read {name}, torn perpetually between hard pragmatism and a conscience that refuses to die cleanly.',
  },
  Shrewd: {
    clause: 'weighing every promise like a clipped coin',
    reputation: 'Few merchants cheat {name} twice; they read a bad bargain in a stranger\'s posture before the silver hits the table.',
  },
  Vindictive: {
    clause: 'nursing every slight until it can be repaid with interest',
    reputation: '{name} forgets favours easily enough, yet keeps a ledger of grudges sharp enough to draw blood years later.',
  },
  Cowardly: {
    clause: 'always eyeing the nearest exit before blades clear leather',
    reputation: 'Nobody expects {name} to hold a doorway alone; their instincts always point toward the safest shadow in the room.',
  },
  Lazy: {
    clause: 'dodging every chore that does not promise immediate coin or warmth',
    reputation: 'When camp needs digging or firewood hauled, {name} has a talent for vanishing until the kettle is already warm.',
  },
  Suspicious: {
    clause: 'treating every smile as a knife hidden behind a sleeve',
    reputation: '{name} sleeps with one boot laced and checks every cup twice, convinced betrayal is only a matter of timing.',
  },
  Ruthless: {
    clause: 'cutting loose anyone or anything that slows their stride',
    reputation: 'Companions know not to stumble beside {name}; sentiment never gets in the way of what keeps them breathing.',
  },
  Worried: {
    clause: 'fretful and tight-shouldered as though the ceiling might drop at any breath',
    reputation: 'A permanent furrow sits between {name}\'s brows, forever tallying all the ways the next hour could go wrong.',
  },
  Bitter: {
    clause: 'chewing on old resentments like sour bark',
    reputation: 'A dry, corrosive bitterness colours everything {name} says, as though the world owes them a debt it refuses to pay.',
  },
  Deceitful: {
    clause: 'bending the truth even when an honest answer would cost nothing',
    reputation: 'Half the stories {name} tells about yesterday contradict the ones they told at breakfast, and they barely blink when caught.',
  },
  Wasteful: {
    clause: 'burning through silver, oil, and rations as though tomorrow will never arrive',
    reputation: 'Coin slips straight through {name}\'s fingers on reckless whims long before the road turns lean.',
  },
  Arrogant: {
    clause: 'looking down their nose at everyone sharing the same ditch',
    reputation: 'Despite mud on their hems, {name} carries an unshakable conviction that they are surrounded by lesser minds.',
  },
};

const BROKEN_BODY_BEATS: Record<string, string> = {
  'Staring manic gaze.':
    'Their eyes stay wide and unblinking, locked onto faces a heartbeat too long with an unsettling, fever-bright intensity. Even seasoned mercenaries shift away when that gaze settles on their throat.',
  'Covered in (for some) blasphemous tattoos.':
    'Faded blue-black ink coils across their forearms and throat — forbidden sigils and crooked scripture that make temple guards reach for their clubs. They keep their sleeves rolled low in polite company, though the ink still peeks above the collar.',
  'Rotting face. Wears a mask.':
    'A stiff, sweat-darkened mask stays strapped over the slow necrosis eating away their cheek, hiding the ruined flesh beneath. Only the faint sweet-sour taint around their collar betrays what waits behind the leather.',
  'Lost three toes, limps.':
    'Three missing toes give their stride an uneven, dragging hitch that worsens whenever cold damp settles into the joints. They have learned to time their footing around the limp, yet every wet cobblestone reminds them of the loss.',
  'Starved: gaunt and pale.':
    'Years of lean winters carved them down to hollow cheeks, chalk-pale skin, and ribs visible through threadbare wool. Strangers often mistake them for a corpse that forgot to lie down until their grip closes on iron.',
  'One hand replaced with rusting hook (d6 damage).':
    'Where their left hand used to be, a pitted iron hook sits lashed to the scarred wrist, clicking softly against cup and scabbard alike. They use it to pry latches, steady packs, and tear flesh with equal indifference.',
  'Decaying teeth.':
    'A tight-lipped scowl hides rows of blackened, crumbling teeth that ache every time cold wind slips between them. When they do bare a grin, even tavern brawlers tend to step back half a pace.',
  'Hauntingly beautiful, unnervingly clean.':
    'Stranger still in this soot-caked land, their features remain hauntingly fine and unnervingly clean, as though grime refuses to cling to them. That spotless poise unsettles ragged folk far more than an honest scar ever could.',
  'Hands caked with sores.':
    'Weeping sores crust their knuckles and palms, forcing them to wrap their fingers in stained linen before gripping steel. Every time the rags unwind, the raw skin underneath looks no closer to healing.',
  'Cataracts slowly but surely spreading in both eyes.':
    'Milky films creep inward across both pupils, dimming distant shapes into grey ghosts while leaving their gaze eerily pale. They tilt their head when listening, relying on sound and close-in instinct to make up for what the haze steals.',
  'Long tangled hair, at least one cockroach in residence.':
    'A matted curtain of unwashed hair hangs past their shoulders, sheltering at least one bold cockroach that occasionally peeks over their collar. Anyone who mentions it earns only a flat stare and a shrug.',
  'Broken, crushed ears.':
    'Both ears are mangled and thickened from old beatings, battered flat into grim souvenirs of fights they barely walked away from. They lean slightly closer when someone whispers, though they catch the clink of drawn steel well enough.',
  'Juddering and stuttering from nerve damage or stress.':
    'Old nerve damage leaves their hands trembling and their words catching in a tight, juddering stutter whenever tension climbs. Fools mistake the tremor for weakness right up until the blade steadies in their fist.',
  'Corpulent, ravenous, drooling.':
    'Heavy-set and perpetually hungry, they breathe wetly through slack lips and eye every ration pack as though they have not eaten in a week. Their bulk hides surprising force whenever someone tries to shoulder them aside.',
  'One hand lacks thumb and index finger, grips like a lobster.':
    'Missing both thumb and forefinger on one hand, they clamp onto hilts and tankards with an uncanny, pincer-like grip. Once those remaining fingers lock onto a collar or rope, prying them loose takes bone-breaking effort.',
  'Red, swollen alcoholic\'s nose.':
    'A bulbous, vein-laced nose glows dull crimson in the middle of their face, advertising decades of cheap rotgut. It twitches at the faintest whiff of fermented mash long before anyone else smells the tavern.',
  'Resting maniac face, making friends is hard.':
    'Even in complete silence their features settle into a wild, unhinged grimace that sends strangers edging toward the door. Making allies takes twice the silver when your calmest expression looks like a threat.',
  'Chronic athlete\'s foot. Stinks.':
    'Rotting damp inside their boots bred a stubborn fungal itch whose sour stench announces itself the moment laces come undone. Companions quickly learn to keep them downwind whenever camp is pitched for the night.',
  'Recently slashed and stinking eye covered with a patch.':
    'A stained leather patch sits over a fresh, suppurating blade-cut across one eye, still weeping faintly under the strap. They turn their whole head to sweep a room, guarding their blind side with practiced paranoia.',
  'Nails cracked and black, maybe about to drop off.':
    'Every fingernail has turned brittle and bruised black to the quick, looking ready to peel loose at the next hard knock. They handle coins and buckles clumsily, wincing only when nobody is looking.',
};

const BAD_HABIT_BEATS: Record<string, string> = {
  'Obsessively collect small sharp stones.':
    'Their pockets clink constantly with dozens of tiny, razor-edged pebbles gathered from every ditch and flagged floor they cross. Whenever talk slows down, they sort the sharpest chips across their knee like miser\'s gold.',
  'Won\'t use a blade without testing it on your own flesh. Arms knitted with scars.':
    'Before trusting any edge in a fight they draw it lightly across their own forearm, leaving pale webs of old test-cuts from wrist to elbow. Only the thin red bead convinces them the steel is awake.',
  'Can\'t stop drinking once you start.':
    'One swallow of ale is never enough; once a flask touches their lips they drink straight through to the dregs and beyond. Sober stretches last only until the next cork pops within arm\'s reach.',
  'Gambling addict. Must bet every day. If you lose, raise and bet again.':
    'No day feels complete without wagering coin or scraps on dice, knucklebones, or passing omens. Every bad throw only hardens their jaw and pushes them to double the stake on the next roll.',
  'Cannot tolerate criticism of any kind. Results in rage and weeping.':
    'Even mild fault-finding sets them off in an ugly storm of shouted fury that collapses just as quickly into bitter tears. Companions learn to phrase every warning as though it were {name}\'s own idea.',
  'Unable to get to the point. Have never actually finished a story.':
    'Around watchfires they wander into sprawling, circular tales that branch off into forgotten tangents and never once reach an ending. Listeners drift off to sleep long before the point ever comes into view.',
  'Best friend is a skull. Carry it with you, tell it everything, you trust no one more.':
    'They haul a yellowed human skull everywhere in their pack, murmuring secrets into its earless temple because no living soul earns that much trust. At dusk they set it beside the fire so it can watch the dark with them.',
  'You pick your nose so deep it bleeds.':
    'In idle moments they dig absentmindedly at their own nose until bright crimson smears across their knuckles. They wipe the red onto their cuff without noticing the disgusted stares across the fire.',
  'Laugh hysterically at your own jokes which you then explain in detail.':
    'Their own bleak jokes send them into breathless, wheezing fits of laughter, followed by painstaking explanations nobody asked to hear. The quieter the room stays, the harder they work to clarify the punchline.',
  'A nihilist. You insist on telling everyone you are a nihilist and explaining why.':
    'They seize every lull in conversation to declare that nothing matters, then lecture anyone within earshot on exactly why. Even bandits have been known to hurry the robbery along just to end the sermon.',
  'Inveterate bug eater.':
    'Beetles, cellar-spiders, and fat moth larvae never stay on the wall for long once they notice them. They crunch them down between sentences with the casual contentment of someone shelling walnuts.',
  'Stress response is aesthetic display. The worse things get the fancier you need to be.':
    'The deadlier a situation turns, the more fussily they straighten their cuffs, smooth their rags, and insist on looking presentable. Even waist-deep in cellar muck, they pause to flick soot off their collar.',
  'Permanent phlegm deposit in throat. Continuously cough, snort, spit and swallow.':
    'A thick rattle sits permanently in their windpipe, punctuated every minute by wet coughs, snorts, and spat phlegm. Stealth turns into a gamble whenever the damp air makes their chest heave.',
  Pyromaniac:
    'Lanterns, dry thatch, and oil-slick beams hold an irresistible pull over them; given half an excuse, they would rather watch a problem burn. Their eyes brighten whenever embers pop high out of a brazier.',
  'Consistently lose important items and forget vital facts.':
    'Keys, names, and crucial warnings slip clean through their memory, leaving them patting empty pockets at the worst possible hour. Half their gear stays tied to their belt with twine simply so it cannot wander off.',
  'Insecure shit-stirrer. Will talk about whoever just left the room.':
    'The instant anyone steps out of earshot, they lean in with whispered poison designed to turn the rest of the room against them. Nothing calms their nerves faster than knowing someone else is under suspicion.',
  'You stutter when lying.':
    'Whenever they try to spin a falsehood, their tongue trips into an unmistakable stammer that gives the trick away. Even simple bluffs unravel the moment their voice catches on the first syllable.',
  'You giggle insanely at the worst possible times.':
    'At gravesides, ambushes, and tense parleys alike, a high, unhinged giggle bubbles out of their throat right when silence matters most. Clamping a hand over their mouth only makes their shoulders shake harder.',
  'You whistle while trying to hide. You will deny this. Whistle when 5, 7, 9, 11 or 13 is rolled on a d20.':
    'Whenever they crouch in shadows trying to stay unseen, a soft, absentminded whistle escapes their lips. If anyone hisses at them to stop, they swear on their life they never made a sound.',
  'You make jewelry from the teeth of the dead. If this can be considered a bad habit.':
    'Quiet hours by the fire find them drilling and stringing teeth pried from fallen foes into rattling necklaces and charms. They claim the ivory brings luck, though nobody else wants to hear it clatter in the dark.',
};

const TROUBLING_TALE_BEATS: Record<string, string> = {
  'Pursued for manslaughter. There is a bounty.':
    'A killing they swore was half-accident put silver on their head, and bounty-seekers still ask after their name in every roadside tavern. Staying in one town past two midnights is an invitation to wake in irons.',
  'In massive debt. The debt is being traded to successively more ruthless groups.':
    'Crushing debts hang over their neck, bought and sold down a chain of creditors where each new ledger-holder carries sharper knives than the last. Every coin they earn feels borrowed against flesh that already belongs to someone else.',
  'Have a rare, sought after item.':
    'Hidden among their rags rests a rare curio that wealthy, dangerous people have already killed to possess. They dare not sell it openly, yet carrying it turns every curious glance into a threat.',
  'Have a cursed never healing wound.':
    'A hexed gash on their body refuses to knit shut, seeping thin red through stiff bandages no matter how many salves are packed into it. Every damp morning brings the same dull throb and fresh stain across their linen.',
  'Had an illegal, immoral and secret affair with a member of the royal family. Has proof.':
    'A scandalous, forbidden affair with someone of royal blood ended in desperate flight, yet {name} kept proof tucked away that could ruin a palace. That single scrap of evidence is both their shield and the reason assassins still watch the crossroads.',
  'Escaped cult member. Terrified and paranoid. Other cultists are everywhere.':
    'They bolted from a blood-sworn cult before the final rite, and every hooded stranger in a crowd still looks like a brother sent to drag them back. They check doorways twice and never trust a hymn sung in unison.',
  'An identity thief who recently killed and replaced this person.':
    'Even the name {name} answers to is stolen — lifted off a corpse they left in a ditch only weeks ago. Sooner or later someone who knew the real owner is bound to step out of the mist and ask the wrong question.',
  'Banished and disowned for unspecified deeds. Can never go home.':
    'Disgraced and formally cast out for deeds they refuse to speak aloud, they know the gallows await if they ever cross their home border again. Every road ahead is exile, and every road behind ends in rope.',
  'Deserted military after witnessing a massacre, bounty on head. Hunted by former friends.':
    'After watching their own regiment butcher innocents, they fled into the night with a deserter\'s price on their head. Worse than the bounty are the old mess-mates still tracking their footprints through the mud.',
  'Very recently murdered a close relative. Very recently.':
    'Blood from a kin-slaying has barely dried beneath their fingernails, and every sudden knock feels like a reckoning catching up. They still catch themselves glancing over their shoulder for a face they already put into the dirt.',
  'A puzzle cube has been calibrated incorrectly (or has it?), awakening a slumbering abomination.':
    'Their meddling with a strange brass puzzle cube twisted its plates out of alignment — or perhaps into it — waking something old and hungry beneath the earth. Ever since, tremors seem to answer whenever they sleep near deep stone.',
  'Evil creatures love the scent of your spoor and are drawn to it, bringing disaster in your wake.':
    'Some foul musk in their sweat draws predators and worse from miles around, turning every quiet camp they keep into bait. Villages rarely ask {name} to stay a second night once the hounds start howling.',
  'A battle wound left a shard of metal slowly inching closer to your heart. Every day there is a 2% chance it reaches it.':
    'An old iron splinter still rides inside their chest, creeping fraction by fraction toward their heart with every ragged breath. Living on borrowed days makes ordinary caution feel like a waste of breath.',
  'Violence forced you into the wilderness. You think waving trees are whispering. You talk to, scream at, attack trees.':
    'Bloodshed drove them into the wilds until the wind-bent trees began whispering back in voices they almost recognized. Now they argue, curse, and occasionally hack at swaying branches whenever the gale rises.',
  'Cursed to share the nightmares of others, you sleep far, far away.':
    'Anyone who beds down beside them wakes screaming from borrowed horrors, forcing {name} to roll their blanket far beyond the firelight. Solitude at night is the only courtesy they can still afford their companions.',
  'At permanent war with all corvids. No contact without some violence. You carry a sling.':
    'An inexplicable blood-feud binds them against every crow, raven, and magpie under heaven, turning every roadside flock into an ambush. That is why a worn leather sling and a pouch of river stones never leave their belt.',
  'After dreaming of an underground temple to a forgotten god you understand the songs of insects and worms.':
    'Ever since a fever-dream showed them a buried temple to an unnamed god, the chittering of beetles and soil-worms has sounded disturbingly like language. Worse still, the things beneath the floorboards seem to know when {name} is listening.',
  'Being tracked and observed by a golem after an agreement which you know has been wiped from your mind.':
    'A tireless clay-and-iron golem shadows them from the treeline over some bargain whose terms were scraped clean out of {name}\'s memory. It never hurries and never speaks — it only waits for the debt to fall due.',
  '"Burn or be burned" is the fate you accept.':
    'Hard years stripped away every softer illusion until only one creed remained — burn or be burned. They stopped praying for mercy long ago and settled for striking first.',
  'Your flesh heals twice as fast, but your companions twice as slow. You see a many-eyed "guardian angel."':
    'Their own cuts knit unnaturally fast while companions beside them linger pale and sluggish, drained by some unseen bargain. High in the rafters or along the ridge, a many-eyed figure only {name} can see watches every drop of blood spilled.',
};

const AFTERMATH_BEATS: string[] = [
  'Carrying that weight across a dying land leaves no room for soft company. {name} keeps their {weapon} within easy reach and measures every stranger by how quickly they could cut them down.',
  'Years of sleeping lightly in damp ditches taught {name} that ghosts and bailiffs both arrive before dawn. Better to stay moving from one ruined threshold to the next than wait for the past to catch up.',
  'Most folk break under half that burden and throw themselves off the cliffs of Terion. {name} simply tightened their belt, checked the edge of their {weapon}, and kept walking into worse weather.',
  'Every mile between Galgenbeck and the northern wastes wears a person thinner, yet {name} refuses to go quietly. What follows them in the dark only makes the shadows underground feel familiar.',
  'No priest will absolve what trails behind {name}, and no magistrate would care to hear their side. On these roads, surviving until dusk is the only verdict that still counts.',
  'By now, bad omens feel less like warnings and more like weather to {name}. As long as their {weapon} holds together and their boots keep out the worst of the mud, the next ruin is as good a refuge as any.',
  'People who carry that kind of past rarely die in clean beds. {name} made peace with that truth early, trading quiet nights for the grim honesty of steel and lanternlight.',
  'Whatever mercy once lived in {name} was ground out somewhere between the last bad winter and the last betrayal. All that remains is stubborn breath and a grip that refuses to open.',
];

const DELVE_MOTIVES: string[] = [
  'Crushed under ledgers held by Galgenbeck collectors, {name} took to crawling through forgotten vaults as the only trade that still pays in clean silver. Down in the dark, debts can at least be answered with iron.',
  'With no honest parish willing to shelter them, {name} trades blood and lantern-oil in buried ruins to buy one more dawn above ground. Each contract is ugly, yet starvation is uglier still.',
  'Convinced the dead walls beneath the soil still whisper truths the living forgot, {name} descends into dark pits half for coin and half to listen. If the world is ending anyway, they mean to see what waits underneath it.',
  'Driven by a restless hunger for vanished relics and forbidden scraps, {name} treats every sealed cellar door as a gamble worth their skin. One rare find could buy freedom — or a faster end.',
  'Certain the Seventh Seal has already cracked beneath the mud, {name} spends their remaining days selling steel for wine, silver, and black humor. A grave underground is no colder than the sky above.',
  'Too stubborn to die weeping in a ditch, {name} takes on suicidal tunnel-work simply to spit in the dark\'s eye until iron finally stops them. If nothing else, they intend to make the dark earn them.',
  'Clutching a {weapon} and {silver} silver pieces, {name} still nurses the foolish hope that one last deep haul will pay enough to vanish for good. Every veteran laughs at that dream, yet nobody stops chasing it.',
  'Survival in this rot costs coin, salt, and sharper iron, so {name} goes where better-fed mercenaries refuse to carry a torch. The pay is blood-stained, but it spends the same at every tavern door.',
  'Nothing above ground holds {name} anymore, and the sunlit roads feel no safer than the crypts. At least in the damp stone below, the monsters show their teeth honestly.',
  'Whether outrunning old sins or chasing a purse heavy enough to silence them, {name} has made peace with earning a living in the dark. With a {weapon} at hand and {silver} silver left to their name, the only road left leads downward.',
];

function fillVars(template: string, pc: Character): string {
  return template
    .replaceAll('{name}', pc.name)
    .replaceAll('{weapon}', pc.weapon.name.toLowerCase())
    .replaceAll('{silver}', String(pc.silver));
}

function resolveOriginBeat(pc: Character, rng: { rngState: number }): string {
  if (pc.classId === 'classless') {
    const pick = CLASSLESS_ORIGINS[rollDie(CLASSLESS_ORIGINS.length, rng) - 1];
    return fillVars(pick, pc);
  }
  const stripped = stripOriginPrefix(pc.traits.origin);
  const direct = ORIGIN_BIO_BEATS[stripped];
  if (direct) return fillVars(direct, pc);
  return formatOriginSentence(pc.classId, pc.traits.origin);
}

function resolveBodyBeat(pc: Character): string {
  const direct = BROKEN_BODY_BEATS[pc.traits.brokenBody.trim()];
  if (direct) return fillVars(direct, pc);
  return `Hard miles and worse company left their mark — ${formatBrokenBodyClause(pc.traits.brokenBody)}`;
}

function resolveHabitBeat(pc: Character): string {
  const direct = BAD_HABIT_BEATS[pc.traits.badHabit.trim()];
  if (direct) return fillVars(direct, pc);
  return toThirdPersonSentence(pc.traits.badHabit);
}

function resolveTaleBeat(pc: Character): string {
  const direct = TROUBLING_TALE_BEATS[pc.traits.troublingTale.trim()];
  if (direct) return fillVars(direct, pc);
  return toThirdPersonSentence(pc.traits.troublingTale);
}

function resolveTemperamentParagraph(pc: Character): string {
  const b1 = TERRIBLE_TRAIT_BEATS[pc.traits.terrible[0].trim()];
  const b2 = TERRIBLE_TRAIT_BEATS[pc.traits.terrible[1].trim()];
  if (b1 && b2) {
    return `${fillVars(b1.reputation, pc)} Those who share a watchfire with ${pc.name} soon find them ${b1.clause}, and ${b2.clause}.`;
  }
  const t1 = formatTerribleTrait(pc.traits.terrible[0]);
  const t2 = formatTerribleTrait(pc.traits.terrible[1]);
  return `Around damp watchfires, other scvm quickly recognize ${pc.name} as ${t1} and ${t2}. Few travelers volunteer to take second watch beside them once their temper shows.`;
}

export function synthesizeCharacterBioBeats(pc: Character, rng: { rngState: number }): CharacterBioBeat[] {
  const classBeat = CLASS_BIO_BEATS[pc.classId];
  const vocation = fillVars(classBeat.vocation, pc);
  const bearing = fillVars(classBeat.bearing, pc);
  const origin = resolveOriginBeat(pc, rng);
  const body = resolveBodyBeat(pc);
  const habit = resolveHabitBeat(pc);
  const tale = resolveTaleBeat(pc);
  const temperament = resolveTemperamentParagraph(pc);
  const aftermath = fillVars(AFTERMATH_BEATS[rollDie(AFTERMATH_BEATS.length, rng) - 1], pc);
  const motive = fillVars(DELVE_MOTIVES[rollDie(DELVE_MOTIVES.length, rng) - 1], pc);

  const arc = rollDie(5, rng);

  // Arc 1: Chronological — Roots & Calling -> Scars & Reckoning -> Watchfire & Road
  if (arc === 1) {
    return [
      { title: 'Roots & Calling', paragraphs: [vocation, origin, bearing] },
      { title: 'Scars & Reckoning', paragraphs: [tale, body, aftermath] },
      { title: 'Watchfire & Road', paragraphs: [temperament, habit, motive] },
    ];
  }

  // Arc 2: In Medias Res — The Reckoning First -> Roots & Flesh -> Company & Road
  if (arc === 2) {
    return [
      { title: 'The Reckoning', paragraphs: [tale, aftermath, bearing] },
      { title: 'Blood & Origins', paragraphs: [vocation, origin, body] },
      { title: 'Around the Fire', paragraphs: [temperament, habit, motive] },
    ];
  }

  // Arc 3: Physical Portrait First — Flesh & Bearing -> Past & Compulsion -> Shadow & Resolve
  if (arc === 3) {
    return [
      { title: 'The Mark You Notice First', paragraphs: [body, bearing, temperament] },
      { title: 'Where They Came From', paragraphs: [vocation, origin, habit] },
      { title: 'The Shadow Behind Them', paragraphs: [tale, aftermath, motive] },
    ];
  }

  // Arc 4: Tavern Reputation — Word on the Road -> Blood & Ash -> Unfinished Debt
  if (arc === 4) {
    return [
      { title: 'Word on the Road', paragraphs: [temperament, habit, bearing] },
      { title: 'Blood & Ash', paragraphs: [vocation, origin, body] },
      { title: 'The Unfinished Debt', paragraphs: [tale, aftermath, motive] },
    ];
  }

  // Arc 5: Craft & Ruin — The Craft That Broke Them -> Watchfire Company -> Into the Dark
  return [
    { title: 'The Craft That Broke Them', paragraphs: [vocation, origin, body] },
    { title: 'Watchfire Company', paragraphs: [temperament, habit, bearing] },
    { title: 'Into the Dark', paragraphs: [tale, aftermath, motive] },
  ];
}

export function synthesizeCharacterBiography(pc: Character, rng: { rngState: number }): string {
  return synthesizeCharacterBioBeats(pc, rng)
    .flatMap((beat) => beat.paragraphs)
    .join('\n\n');
}
