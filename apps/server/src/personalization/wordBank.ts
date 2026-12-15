/**
 * Curated frequency-ordered English typing word corpus covering everyday connectors,
 * common consonant/vowel bigrams, double letters, and rare keys (q, x, z, j, k, v).
 * Built locally at startup into inverted char/bigram indices in <10ms.
 */
const RAW_WORD_CORPUS = `
the be to of and a in that have i it for not on with he as you do at
this but his by from they we say her she or an will my one all would there their what
so up out if about who get which go me when make can like time no just him know take
people into year your good some could them see other than then now look only come its over think also
back after use two how our work first well way even new want because any these give day most us
is are was were been being am had has did does doing done made said went got saw took came gave
found kept felt left brought thought told knew asked seemed called tried needed turned started moved lived worked played
run walk talk read write type test check build learn grow keep hold bring begin show hear mean set
put pay meet sit stand lose fall send build spend grow open walk win offer remember love consider appear
buy wait serve die send expect stay fall cut reach kill remain suggest raise pass sell require report decide
pull return explain hope develop carry break receive agree support hit produce eat cover catch draw choose cause point listen

about above across act action actually add address admit adult affect after again against age agency agent ago agree
ahead air allow almost alone along already also although always among amount analysis animal another answer any anyone anything
appear apply approach area argue arm around arrive art article artist assume attack attention attorney author authority available avoid
away baby back bad bag ball bank bar base beat beautiful because become bed before begin behavior behind believe benefit
best better between beyond big bill billion bit black blood blue board body book born both box boy break bring
brother budget build building business buy call camera campaign cancer candidate capital car card care career carry case catch cause
cell center central century certain certainly chair challenge chance change character charge check child choice choose church citizen city
civil claim class clear clearly close coach cold collection college color come commercial common community company compare computer concern
condition conference congress consider consumer contain continue control cost could country couple course court cover create crime cultural
culture cup current customer cut dark data daughter day dead deal death debate decade decide decision deep defense degree
democrat democratic describe design despite detail determine develop development die difference different difficult dinner direction director
discover discuss discussion disease do doctor dog door down draw dream drive drop drug during each early east easy
eat economic economy edge education effect effort eight either election else employee end energy enjoy enough enter entire environment
environmental especially establish even evening event ever every everybody everyone everything evidence exactly example executive exist expect
experience expert explain eye face fact factor fail fall family far fast father fear federal feel feeling few field
fight figure fill film final finally financial find fine finger finish fire firm first fish five floor fly focus follow
food foot for force foreign forget form former forward four free friend from front full fund future game garden gas
general generation get girl give glass go goal good government great green ground group grow growth guess gun guy hair
half hand hang happen happy hard have he head health hear heart heat heavy help her here herself high him
himself his history hit hold home hope hospital hot hotel hour house how however huge human hundred husband idea identify
if image imagine impact important improve in include including increase indeed indicate individual industry information inside instead institution
interest interesting international interview into investment involve issue it item its itself job join just keep key kid kill
kind kitchen know knowledge land language large last late later laugh law lawyer lay lead leader learn least leave left
leg legal less let letter level lie life light like likely line list listen little live local long look lose
loss lot love low machine magazine main maintain major majority make man manage management manager many market marriage material
matter may maybe me mean measure media medical meet meeting member memory mention message method middle might military million
mind minute miss mission model modern moment money month more morning most mother mouth move movement movie mr mrs much
music must my myself name nation national natural nature near nearly necessary need network never new news newspaper next nice
night no none nor north not note nothing notice now number occur of off offer office officer official often oh
oil ok old on once one only onto open operation opportunity option or order organization other others our out outside
over own owner page pain painting paper parent part participant particular particularly partner party pass past patient pattern pay
peace people per perform performance perhaps period person personal phone physical pick picture piece place plan plant play player
pm point police policy political politics poor popular population position positive possible power practice prepare present president pressure
pretty prevent price private probably problem process produce product production professional professor program project property protect prove provide
public pull purpose push put quality question quickly quite race radio raise range rate rather reach read ready real
reality realize really reason receive recent recently recognize record red reduce reflect region relate relationship religious remain remember
remove report represent republican require research resource respond response responsibility rest result return reveal rich right rise risk road
rock role room rule run safe same save say scene school science scientist score sea season seat second section security
see seek seem sell send senior sense series serious serve service set seven several shake share she shoot short shot
should shoulder show side sign significant similar simple simply since sing single sister sit site situation six size skill skin
small smile so social society soldier some somebody someone something sometimes son song soon sort sound source south southern space
speak special specific speech spend sport spring staff stage stand standard star start state statement station stay step still stock
stop store story strategy street strong structure student study stuff style subject success successful such suddenly suffer suggest summer
support sure surface system table take talk task tax teach teacher team technology television tell ten tend term test than
thank that the their them themselves then theory there these they thing think third this those though thought thousand threat
three through throughout throw thus time to today together tonight too top total touch toward town trade traditional training travel
treat treatment tree trial trip trouble true truth try turn tv two type under understand unit until up upon us
use usually value various very victim view violence visit voice vote wait walk wall want war watch water way we
weapon wear week weight well west western what whatever when where whether which while white who whole whom whose why
wide wife will win wind window wish with within without woman wonder word work worker world worry would write writer
wrong yard yeah year yes yet you young your yourself

ability absence academy accent accept access account accurate achieve acquire activate adapt add adjust admire adopt advance adventure advice
advise affair afford afraid agency agenda agent agile agree aid aim aircraft airline airport alarm album alert align alive allow
almost alpha alter alternate always amaze anchor ancient angle animal ankle announce annual answer antenna anticipate anxious anyone apart apology
appeal appear apple apply appoint appreciate approach approve archive area argue arise armor army arrange arrest arrive arrow article artist
aspect assemble assert assess asset assign assist associate assume assure astonish athlete atlas attach attack attempt attend attitude attorney
attract auction audio audit author autumn avail avenue average avoid awake award aware away awesome awkward axis

badge balance balcony ballot bamboo banana band bank banner bargain barrel barrier base basic basin basis basket batch battery beach
beacon beam bean bear beast beat beauty became become beef before began begin behalf behave behind belief believe bell belong
below belt bench bend beneath benefit berry beside best better between beyond bicycle bid bike bill binary bind biology
bird birth biscuit bishop bit bite bitter black blade blame blank blanket blast blaze bleed blend bless blind blink block
blonde blood bloom blossom blow blue bluff blunt blur blush board boast boat body boil bold bolt bomb bond bone
bonus book boom boost boot border bore borrow boss both bother bottle bottom bounce bound bow bowl box boy brace
bracket brain brake branch brand brass brave bread break breath breathe breed breeze brew brick bridge brief bright brilliant bring
broad broke broken bronze brook broom brother brought brown browse brush bubble bucket bud budget buffer bug build bulb bulk
bullet bump bunch bundle burden bureau burn burst bury bus bush business busy butter button buy buzz bypass byte

cabin cabinet cable cache cactus cafe cage cake calculate calendar calm camel camera camp campaign canal cancel cancer candle candy
cannon canoe canvas canyon cap capable capacity cape capital captain capture car carbon card care career careful cargo carpet carry
cart carve case cash casino cast castle casual cat catalog catch category cattle cause caution cave cease ceiling celebrate cell
cement census center central century ceramic cereal certain chain chair chalk challenge chamber champ champion chance change channel chaos chapter
character charge charity charm chart chase cheap cheat check cheek cheer cheese chef chemical cherry chest chew chick chief child
chill chimney chin chip chocolate choice choose chop chord chorus chosen chrome chunk church cigar cinema circle circuit citizen city
civic civil claim clamp clan clap clarify clarity clash clasp class classic clause claw clay clean clear clerk clever click
client cliff climate climb cling clinic clip clock clog clone close closet cloth cloud clown club clue clump cluster clutch
coach coal coast coat cobweb cocoa code coffee coil coin cold collapse collar collect college colony color column combat combine
come comedy comfort comic command comment commerce commit common compact company compare compass compel compete compile complain complete complex
comply compose compound compress compute conceal concede concept concern concert conclude concrete conduct confer confess confirm conflict conform
confuse connect conquer consent conserve consider consist console constant construct consult consume contact contain content contest context continue
contract contrast control convert convey convince cook cookie cool cooperate cope copy coral core corn corner correct corridor cost cottage
cotton couch cough could council count counter country county couple courage course court cousin cover cow cowboy cozy crack cradle
craft cram crane crash crate crawl craze crazy cream create creature credit creek creep crew cricket crime crisp critic crop
cross crouch crowd crown crucial crude cruel cruise crumb crunch crush crust cry crystal cube cubic cue cuff cult culture
cupboard curb cure curious curl current curry curse curtain curve cushion custom cute cycle

dad daily dairy daisy dam damage damp dance danger dare dark darling dash data database date daughter dawn day dead
deaf deal dealer dear death debate debris debt decade decay decent decide decimal deck declare decline decorate decrease dedicate deed
deep defeat defend defense define definite degree delay delete delicate delight deliver demand demo democracy demon deny depart depend
deposit depth deputy derive describe desert deserve design desire desk despair despite destroy detail detect determine develop device devil
devote diagram dial diamond diary dice dictate die diesel diet differ difference different difficult dig digest digit dilemma dim dimension
dine dinner dinosaur dip direct direction director dirt dirty disable disagree disappear disaster disc discard discipline disclose discount discover
discuss disease dish disk dismiss display dispute distance distant distinct distract distribute district disturb dive diverse divide divine division
divorce dizzy do dock doctor document dodge dog doll dollar dolphin domain dome domestic dominant dominate donate done donkey donor
door dose dot double doubt dough dove down dozen draft drag dragon drain drama drank draw drawer dread dream dress
drew drift drill drink drip drive driver drop drought drove drown drug drum drunk dry duck due dug dull dumb
dump dune dunk duplicate durable during dust duty dwarf dwell dye dynamic

eager eagle ear early earn earth ease east easy eat echo eclipse economy edge edit educate effect effort egg eight
either elbow elder elect electric elegant element elephant elevate eleven else embark embarrass embed embrace emerge emotion emphasis employ
empty enable enact enclose encounter encourage end endeavor endless endorse endure enemy energy enforce engage engine engineer enhance enjoy
enormous enough enroll ensure enter enterprise entertain entire entity entrance entry envelope envy episode equal equip era erase erect
erode error escape escort essay essence establish estate estimate eternal ethics evade evaluate even evening event eventual ever every
evidence evil evoke evolve exact exam examine example exceed excel except exchange excite exclude excuse execute exercise exhaust exhibit
exist exit expand expect expense experience experiment expert explain explode explore export expose express extend extent extra extract extreme
eye eyebrow

fabric face facility fact factor factory fade fail faint fair fairy faith fake fall false fame familiar family famous fan
fancy fantasy far fare farm fashion fast fat fatal fate father fatigue fault favor favorite fax fear feast feather feature
federal fee feed feel fellow female fence ferry festival fetch fever few fiber fiction field fierce fifteen fifth fifty fight
figure file fill film filter final finance find fine finger finish finite fire firm first fiscal fish fist fit fitness
five fix flag flame flank flap flare flash flask flat flavor flaw flee fleet flesh flex flick flight fling flip
float flock flood floor flora flour flow flower fluid flush flute fly foam focus fog fold folk follow fond food
fool foot football for forbid force forecast foreign forest forever forget forgive fork form formal format former formula fort forth
fortune forty forum forward fossil foster fought foul found fountain four fourth fox fraction fragile frame frank fraud free freedom
freeze freight French frequent fresh friction friend fright frog from front frost frown froze fruit frustrate fry fuel full fun
function fund funeral funny fur furious furnace furnish furniture further fury fuse fusion future fuzzy

gadget gain galaxy gallery gallon gallop gamble game gang gap garage garbage garden garlic garment gas gasp gate gather gauge
gave gaze gear gem gender general generate generous genius gentle genuine geography geometry gesture get ghost giant gift giggle ginger
girl give glad glance glare glass gleam glide glimpse glitter globe gloom glory gloss glove glow glue goal goat god
gold golf gone good goose gorge gossip got govern governor grab grace grade gradual graduate grain grand grant grape graph
grasp grass grateful grave gravel gravity gray graze great greed green greet grew grid grief grill grim grin grind grip
grit groan grocery groom groove grope gross ground group grow growl growth guard guess guest guide guild guilt guitar gulf
gull gulp gum gun guru gust gut guy gym

habit hack hail hair half hall halt hammer hamster hand handle hang happen happy harbor hard hardly harm harmony harness
harsh harvest haste hat hatch hate haul haunt have haven hawk hay hazard hazel head heal health heap hear heart
heat heaven heavy hedge heel height heir held helicopter hell hello helmet help helper hence her herb herd here heritage
hero hesitate hey hidden hide high hike hill him hint hip hire his history hit hitch hive hoard hobby hockey
hold hole holiday hollow holly home honest honey honor hood hoof hook hoop hop hope horizon horn horror horse hose
hospital host hot hotel hound hour house hover how however howl hub hug huge human humble humor hump hundred hung
hunger hunt hurdle hurl hurry hurt husband hush hut hybrid hymn

ice icon idea ideal identify idle idol ignite ignore ill illegal illness illusion illustrate image imagine imitate immense immune impact
impair impart impatient impede impel implement imply import impose impress improve impulse in inch incident include income increase indeed index
indicate indoor induce industry infant infect infer infinite inflame inflate inflict influence inform infra infuse genius inhabit inhale inherit
initial inject injure ink inland inlet inner innocent input inquire insect insert inside insist inspect inspire install instance instant instead
instinct instruct instrument insult insure intact intake integer integrate intend intense intent interact interest interfere interior internal interpret
interrupt interval intervene intimate into introduce invade invalid invent invest investigate invite involve inward iron island isolate issue it
item ivory

jacket jade jail jam jar jargon jaw jazz jealous jean jeep jelly jerk jersey jest jet jewel jigsaw job jockey
join joint joke jolly jolt journal journey joy judge juice juicy jump junction jungle junior junk jury just justice justify

keen keep keg kelp kennel kept kernel kettle key keyboard kick kid kidnap kidney kill kiln kilo kind king kingdom
kiss kit kitchen kite kitten knee kneel knew knife knight knit knob knock knot know knowledge known knuckle koala

label labor laboratory lace lack ladder ladle lady lag lake lamb lame lamp lance land landing landlord landmark landscape lane
language lantern lap lapse laptop large laser last late lately later latest latin latter laugh launch laundry lava law lawn
lawyer lay layer lazy lead leader leaf league leak lean leap learn lease least leather leave lecture led ledge left
leg legacy legal legend leisure lemon lend length lens lent less lesson let letter level lever liable liberal liberty library
license lick lid lie life lift light like likely limb lime limit limp line linear linger link lion lip liquid list
listen lit literal literary literature little live lively liver lizard load loaf loan lobby local locate lock lodge loft log
logic logo lonely long look loop loose loot lord lose loss lost lot loud lounge love lovely lover low lower
loyal luck lucky luggage lumber lump lunar lunch lung lure lurk lush luxury lyric

machine mad madam made magic magnet maid mail main maintain major majority make male mall mama manage manager mandate mango
manifest manner mansion manual manufacture many map maple marathon marble march margin marine mark market marriage marry marsh marvel mask
mass massive master match mate material math matrix matter mature maximum may maybe mayor maze me meadow meal mean meant
measure meat mechanic mechanism medal media medical medicine medium meet melody melt member membrane memo memory men mend mental mention
menu merchant mercy mere merge merit merry mesh mess message metal meter method metric metro mice middle midnight might mild
mile military milk mill million mimic mind mine mineral mingle minimal minimum minister minor minority mint minus minute miracle mirror
mirth miss missile mission mist mistake mister mix mixture moan moat mob mobile mock mode model moderate modern modest modify
moist mold mole molecule moment monarch money monitor monkey monster month mood moon moor moral more morning mortal mortar mosaic
mosquito moss most motel mother motion motive motor motto mold mount mountain mouse mouth move movie much muck mud muffin
mug mule multiple multiply mumble mummy munch municipal murder murmur muscle museum mush mushroom music must mustard mute mutter mutton
mutual my myself mystery myth

nail naive naked name nap napkin narrow nasty nation native natural nature naval navigate navy near nearby neat necessary neck
need needle negative neglect neighbor neither neon nephew nerve nest net network neutral never new news next nice nickel niece
night nightmare nimble nine nineteen ninety ninth nitrogen no noble nobody nod noise noisy nomad none noon nor norm normal
north nose nostril not notable note nothing notice notify notion noun novel november now nowhere nozzle nuclear nude nudge null
number numerous nurse nut nylon

oak oar oasis oat oath obey object oblige obscure observe obtain obvious occasion occupy occur ocean october odd odds of
off offend offer office officer official offset often oil okay old olive omit on once one onion online only onto
open opera operate opinion opponent opportunity oppose optic optical option orange orbit orchard order ordinary organ organic organize orient
origin original ornament orphan other otherwise ought ounce our out outcome outdoor outer outfit outing outlet outline output outside oval
oven over overall overcome overflow overhead overlap overlook overnight oversee overtake overview owe owl own owner ox oxygen oyster ozone

pace pack package pact pad paddle page paid pail pain paint pair palace pale palm pan panda panel panic pant
pantry papa paper parade parcel pardon parent park parlor parrot part partial particle partner party pass passage passenger passion passive
past pasta paste pastor pat patch patent path patient patrol patron pattern pause pave paw pawn pay payment peace peach
peak peanut pear pearl peasant pebble pecan pedal peek peel peep peer peg pelican pellet pelt pen penalty pencil pendant
penetrate penguin penny people pepper per perceive percent perception perch perfect perform perfume perhaps peril period perish perk permanent
permit persist person personal persuade pest pet petal petition petrol phantom phase pheasant phenomenon philosophy phone photo phrase physical
piano pick pickle picnic picture pie piece pier pierce pig pigeon pike pile pill pillar pillow pilot pin pinch pine
pink pint pioneer pipe pistol pit pitch pity pixel pizza place placid plague plain plan plane planet plank plant plaster
plastic plate plateau platform platinum platter play player plaza plea plead pleasant please pledge plenty plight plot plow pluck plug
plum plumber plump plunge plural plus plush pocket pod poem poet poetry point poise poison poke polar pole police policy
polish polite poll pollen pollute polo polygon pond ponder pony pool poor pop popcorn popular populate porch pore pork port
portable portal portion portrait pose position positive possess possible post postal poster pot potato potent potential potion pouch poultry
pound pour powder power practical practice praise prank pray prayer preach precede precious precise predict prefer prefix pregnant prejudice
preliminary premier premise prepare prescribe presence present preserve preside press pressure presume pretend pretty prevail prevent previous
prey price pride priest primary prime primitive prince princess principal principle print prior prison privacy private prize pro probable
problem proceed process proclaim procure produce product profession professor profile profit program progress prohibit project prolong prominent
promise promote prompt prone proof prop propel proper property prophet proportion propose prose prospect protect protein protest proud prove
provide province provision provoke prow prude prune pry psalm pub public publish puck pudding puddle puff pug pull pulp pulse
pump pumpkin punch punctual puncture punish punk pupil puppet puppy purchase pure purge purple purpose purse pursue push put putrid
puzzle pyramid

quack quad quail quaint quake qualify quality quantify quantity quarrel quarry quart quarter quartz quash quasi queen queer quell
quench query quest question queue quick quiet quill quilt quince quintet quirk quit quite quiver quiz quota quote quotidian quotient

rabbit race rack radar radial radiate radical radio radish radius raffle raft rage raid rail rain rainbow raise rake rally
ram ramble ramp ranch random range rank ransom rant rap rapid rare rarely rash raspberry rat rate rather ratio ration
rational rattle rave raven raw ray razor reach react read ready real reality realize really realm ream reap rear reason
rebel rebuild recall receipt receive recent recipe recite reckon reclaim recognize recommend record recover recruit red redeem reduce reed
reef reel refer refine reflect reform refrain refresh refuge refund refuse regain regard regime region register regret regular regulate
reign reinforce reject relate relax relay release relevant reliable relief relieve religion rely remain remark remedy remember remind remote
remove render renew rent repair repeat repel replace reply report represent reproduce republic request require rescue research resemble resent
reserve reside resign resist resolve resort resource respect respond response rest restore restrain restrict result resume retail retain retire
retreat return reveal revenge revenue reverse review revise revive revoke revolt reward rhythm rib ribbon rice rich rid riddle ride
ridge rifle rift right rigid rigor rim rind ring rinse riot rip ripe ripple rise risk ritual rival river road
roam roar roast rob robe robin robot robust rock rocket rod rode rogue role roll roman romance roof rook room
roost root rope rose roster rot rotate rotten rough round route routine rover row royal rub rubber rubbish ruby rudder
rude rug rugby ruin rule ruler rumble rumor run rung runner runway rural rush rust rustic ruthlessly rye

sack sacred sad saddle safari safe sag sage said sail saint sake salad salary sale saline salmon salon salt salute
salvage same sample sand sandal sandwich sane sang sank sap sapphire sarcasm sash sat satan satellite satin satisfy saturate sauce
saucer sausage savage save savior savor saw sax say scaffold scald scale scalp scam scamper scan scandal scar scarce scare
scarf scarlet scatter scene scent schedule scheme scholar school science scissors scold scoop scope scorch score scorn scorpion scout scowl
scramble scrap scrape scratch scrawl scream screech screen screw scribble script scroll scrub sculpt scum sea seal seam search season
seat second secret section sector secure see seed seek seem seen seep segment seize seldom select self sell senate send
senior sense sentence separate sequel sequence serene serial series serious sermon serpent servant serve service session set settle seven
several severe sew sewer sex shabby shack shade shadow shaft shake shaky shall shallow sham shame shampoo shape share shark
sharp shatter shave shawl she shear shed sheep sheer sheet shelf shell shelter shepherd sheriff shield shift shine shiny ship
shirt shiver shock shoe shook shoot shop shore short shot should shoulder shout shove shovel show shower shred shrewd shriek
shrill shrimp shrine shrink shroud shrub shrug shrunk shudder shuffle shun shut shutter shuttle shy sick side siege sieve sigh
sight sign signal signature silence silent silk silly silver similar simple simply simulate sin since sincere sing single sink sip
sir siren sister sit site situate six sixteen sixty size skate sketch ski skid skill skim skin skip skirt skull
sky slab slack slam slander slang slant slap slash slate slave slay sled sleek sleep sleet sleeve slice slick slid
slide slight slim slime sling slip slit sliver slogan slope slot slow slug slump slung slurp slush sly smack small
smart smash smear smell smile smirk smith smoke smoky smooth smother smudge snack snag snail snake snap snare snarl snatch
sneak sneer sneeze sniff snip snob snoop snore snorkel snout snow snug soak soap soar sob soccer social society sock
socket soda sofa soft software soggy soil solar sold soldier sole solemn solid solo solution solve somber some somebody somehow
someone something sometime somewhat somewhere son sonar song sonic soon soot soothe sop sore sorrow sorry sort soul sound soup
sour source south southern souvenir sow space spade span spank spare spark sparkle sparrow sparse spasm spat spatial spawn speak
spear special species specific specify speck spectacle speech speed spell spend spent sphere spice spider spike spill spin spinach spindle
spine spiral spirit spit spite splash splendid splice splint split spoil spoke spoken sponge sponsor spoof spook spool spoon sport
spot spouse spout sprain sprang sprawl spray spread spree sprig spring sprinkle sprint sprout spruce sprung spud spun spur spurn
spurt spy squad square squash squat squeak squeal squeeze squid squint squirm squirt stab stable stack stadium staff stage stagger
stain stair stake stale stalk stall stammer stamp stand standard staple star starch stare stark start starve state static station
statue status stay steady steak steal steam steel steep steer stem step stereo stern stew stick sticky stiff stifle still
stilt stimulate sting stingy stink stint stir stitch stock stocking stomach stone stony stood stool stoop stop storage store stork
storm story stout stove stow straddle straight strain strait strand strange strap straw stray streak stream street strength stress stretch
strict stride strike string strip stripe strive stroke stroll strong struck structure struggle strum strut stub stubble stubborn stuck stud
student studio study stuff stumble stump stun stung stunk stunt stupid sturdy stutter style subdue subject sublime submit subscribe subtle
subtract suburb subway succeed success such suck sudden sue suffer suffice suffix sugar suggest suit suite sulfur sulk sullen sultan
sum summary summer summit summon sun sunday sundown sunflower sunk sunny sunrise sunset sunshine super superb superior superlative supermarket
supper supply support suppose suppress supreme sure surface surge surgeon surgery surplus surprise surrender surround survey survive suspect suspend
sustain swallow swam swamp swan swap swarm swat sway swear sweat sweater sweep sweet swell swept swerve swift swim swine
swing swipe swirl switch swivel swoon swoop sword swore sworn swung syllable symbol symptom sync syndrome syntax synthetic syrup system

tab table tablet tack tackle tact tag tail tailor take tale talent talk tall tally tame tan tangle tank tap
tape taper target tariff tarmac tart task taste tatter tattoo taught taunt tavern tax taxi tea teach team tear tease
technical technique technology tedious teen teeth telegram telegraph telephone telescope tell temper temple tempo temporary tempt ten tenant tend
tender tennis tense tent tenth tenure term terminal terminate terrace terrain terrible terrific territory terror test testify text texture thank
that thatch thaw the theater theft their them theme themselves then theory therapy there thermal these thesis they thick thief
thigh thin thing think third thirst thirteen thirty this thorn thorough those though thought thousand thrash thread threat three threw
thrift thrill thrive throat throb throne throng throttle through throw thrown thrust thud thug thumb thump thunder Thursday thus tick
ticket tickle tide tidy tie tier tiger tight tile till tilt timber time timid tin tingle tinker tinkle tinsel tint
tiny tip tiptoe tire tired tissue title to toad toast tobacco today toddler toe together toil toilet token told tolerate
toll tomato tomb tomorrow ton tone tongue tonight too took tool toot tooth top topic torch tore torment tornado torpedo
torrent torso torture toss total touch tough tour tourist tournament tow toward towel tower town toxic toy trace track tract
trade tradition traffic tragedy trail train trait traitor tram tramp trample trance tranquil transact transfer transform transit translate transmit
transparent transplant transport trap trash travel tray tread treasure treat treaty tree trek tremble tremendous trench trend trial triangle tribe
trick trickle tried trifle trigger trim trinity trinket trio trip triple tripod triumph trivial troll troop trophy tropical trot trouble
trough troupe trouser trout truce truck trudge true truly trump trumpet trunk trust truth try tub tube tuck Tuesday tuft
tug tulip tumble tummy tumor tuna tune tunic tunnel turban turbine turf turkey turmoil turn turnip turtle tusk tutor tux
tuxedo twang tweak tweed tweet tweezers twelve twenty twice twig twilight twin twine twinge twinkle twirl twist twitch twitter two
tycoon type typical tyrant

ugly ultimate umbrella umpire unable unaffected unanimous unaware uncle uncover under undergo underground underline undermine understand undertake undo
uneasy unequal uneven unexpected unfair unfold unhappy uniform unify union unique unit unite universe university unknown unless unlike unlikely
unload unlock unlucky unnecessary unpack unpleasant unplug unreal unrelated unrest unsafe unseen unstable untidy until untimely unto untie unusual
unveil unwind unwrap up update upgrade uphold upon upper upright uproar upset upside upstairs upstream uptake upward urban urge urgent
us usage use useful useless user usher usual utensil utility utilize utter

vacant vacate vacation vaccine vacuum vague vain vale valid valley valor valuable value valve vampire van vandal vanilla vanish vanity
vanquish vapor variable variant variation variety various varnish vary vase vast vat vault veal vector veer vegetable vehicle veil
vein velocity velvet vendor veneer venom vent venture venue verb verbal verdict verify vermin versatile verse version versus vertical very
vessel vest veteran veto vex via viable vial vibrant vibrate vicar vice vicinity vicious victim victor victory video view vigil
vigor vile villa village villain vine vinegar vineyard vintage vinyl viola violate violet violin viper viral virgin virtual virtue virus
visa visible vision visit visitor visual vital vitamin vivid vocal vocation vogue voice void volatile volcano volley volt volume voluntary
volunteer vomit vote voucher vow vowel voyage vulgar vulnerable vulture

wad waddle wade wafer waffle wag wage wager wagon waist wait waiter waive wake walk wall wallet wallop wallow walnut
walrus waltz wan wand wander wane want war ward warden wardrobe ware warehouse warm warmth warn warp warrant warrior wart
wary was wash wasp waste watch water waterfall waterproof watt wave waver wax way weak weaken wealth wealthy weapon wear
weary weasel weather weave web wed wedding wedge Wednesday weed week weekend weekly weep weigh weight weird welcome weld welfare
well went wept were west western wet whale wharf what whatever wheat wheel wheeze whelp when whenever where whereas whereby
wherein wherever whether which whiff while whim whimper whimsical whine whinny whip whir whirl whisk whisker whiskey whisper whistle white
whittle who whoever whole wholesome whom whose why wick wicked wicker wicket wide widen widow width wield wife wig wiggle
wild wilderness wildlife wile will willing willow wilt wily wimp win wince winch wind window windy wine wing wink winner
winter wipe wire wireless wisdom wise wish wisp wistful wit witch with withdraw wither withhold within without witness witty wizard
wobble woe woke wolf woman womb women won wonder wonderful woo wood wooden woodpecker wool word wore work worker world
worm worn worry worse worship worst worth worthy would wound wove wrap wrath wreak wreath wreck wren wrench wrest wrestle
wretch wriggle wring wrinkle wrist write writer writhe writing written wrong wrote wrung wry

xenon xerox xylem yacht yak yam yank yard yarn yawn year yearn yeast yell yellow yelp yes yesterday yet yield
yoga yogurt yoke yolk yonder you young youngster your yours yourself youth yowl yucca yule

zeal zealous zebra zenith zero zest zigzag zinc zing zipper zircon zodiac zombie zone zoo zoom zucchini zygote
`;

export interface WordEntry {
  word: string;
  freqRank: number;
  length: number;
  uniqueChars: string[];
  uniqueBigrams: string[];
}

export interface WordBankIndex {
  words: WordEntry[];
  byChar: Map<string, number[]>;
  byBigram: Map<string, number[]>;
  connectorIndices: number[];
}

function buildWordBankIndex(): WordBankIndex {
  const seen = new Set<string>();
  const words: WordEntry[] = [];
  const byChar = new Map<string, number[]>();
  const byBigram = new Map<string, number[]>();

  const rawTokens = RAW_WORD_CORPUS.split(/\s+/);
  for (const token of rawTokens) {
    const w = token.trim().toLowerCase();
    if (w.length < 2 || w.length > 14 || !/^[a-z]+$/.test(w)) {
      continue;
    }
    if (seen.has(w)) continue;
    seen.add(w);

    const charSet = new Set<string>();
    const bigramSet = new Set<string>();
    for (let i = 0; i < w.length; i++) {
      charSet.add(w[i]!);
      if (i > 0) {
        bigramSet.add(`${w[i - 1]!}${w[i]!}`);
      }
    }

    const idx = words.length;
    const entry: WordEntry = {
      word: w,
      freqRank: idx,
      length: w.length,
      uniqueChars: Array.from(charSet),
      uniqueBigrams: Array.from(bigramSet),
    };
    words.push(entry);

    for (const ch of entry.uniqueChars) {
      let arr = byChar.get(ch);
      if (!arr) {
        arr = [];
        byChar.set(ch, arr);
      }
      arr.push(idx);
    }

    for (const bg of entry.uniqueBigrams) {
      let arr = byBigram.get(bg);
      if (!arr) {
        arr = [];
        byBigram.set(bg, arr);
      }
      arr.push(idx);
    }
  }

  // Natural short high-frequency connector pool for smooth pacing between drill words
  const connectorIndices: number[] = [];
  for (let i = 0; i < words.length && connectorIndices.length < 180; i++) {
    const w = words[i]!;
    if (w.length >= 2 && w.length <= 6) {
      connectorIndices.push(i);
    }
  }

  return { words, byChar, byBigram, connectorIndices };
}

export const ENGLISH_WORD_BANK = buildWordBankIndex();
