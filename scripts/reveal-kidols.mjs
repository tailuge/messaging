#!/usr/bin/env node
// Seed generator for the reveal decks (`<ul id="challenge-data">` in
// src/client/reveal/index.html). Collects one entry per famous female
// celebrity — South Korean — one per Taiwanese pop star of either gender, a
// "tokyo" deck of that city's landmarks, a "taipei" deck of Taipei's and
// Taiwan's, a "movies" deck of hand-picked cult films, a "vogue" deck of
// British Vogue cover models read off the list article, a "kfood" deck of Korean
// late-night food and street snacks linked to ko.wikipedia, and writes a
// human-review page to docker/html/decks.html,
// served by nginx alongside the client, so the
// candidate links, images and licences can be eyeballed in a browser before any
// of it is pasted into index.html. Each deck gets its own collapsed section and
// its images are only fetched once that section is opened.
//
// Only JSON metadata is ever requested — no image, thumbnail or wiki page is
// downloaded. A single concurrent pass over `generator=categorymembers` with
// `prop=pageimages|info|pageviews|pageprops` gives every card its data:
//   * `pageimages` -> the canonical Wikimedia image URL and the Commons file name
//                     (never the image itself)
//   * `info`       -> article size
//   * `pageviews`  -> views over the last 60 days
//   * `pageprops`  -> disambiguation flag and the Wikidata QID
//
// Each card carries both raw metrics — `data-bytes` (article size) and
// `data-views` (60-day pageviews) — while `data-rating` normalises whichever one
// ranks the deck (ascending, exactly like the existing entries).
//
// Attribution: Commons images are mostly CC BY / CC BY-SA, which require credit,
// so the selected images get one extra metadata call (`prop=imageinfo`,
// `iiprop=extmetadata`) that adds `data-image-license`, `data-image-license-url`,
// `data-image-author`, `data-image-page` (the Commons file page to link) and,
// when Commons flags one, `data-image-restrictions` (e.g. personality rights).
//
// Usage:
//   node scripts/reveal-kidols.mjs                 # all decks, top 32 by article size
//   node scripts/reveal-kidols.mjs --deck taiwan   # just one deck
//   node scripts/reveal-kidols.mjs --deck taiwan --sort views
//   node scripts/reveal-kidols.mjs --limit 100     # a longer list
//   node scripts/reveal-kidols.mjs --sort views    # rank by 60-day pageviews, not article size
//   node scripts/reveal-kidols.mjs --min-score 5000 # drop the less famous tail
//   node scripts/reveal-kidols.mjs --depth 0       # seeds only, no subcategory walking
//   node scripts/reveal-kidols.mjs --no-licence    # skip the attribution lookup (Commons)
//   node scripts/reveal-kidols.mjs --nonfree       # include non-free (fair use) lead images
//   node scripts/reveal-kidols.mjs --out path.html # write the review page elsewhere
//   node scripts/reveal-kidols.mjs --json          # JSON records to stdout instead
//
// Everything except an explicit `--json` goes to the review page, and progress
// goes to stderr, so stdout stays clean.

import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const API = "https://en.wikipedia.org/w/api.php";
// Pinned decks can be authored in another language: the Korean food deck is
// written in Korean, so its articles are read from ko.wikipedia and its links
// point there. Everything ship-wrong defaults to enwiki.
const wikiApi = (lang = "en") => `https://${lang}.wikipedia.org/w/api.php`;
// The image files live here; only their attribution metadata is read.
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const WIKIDATA_API = "https://www.wikidata.org/w/api.php";
const USER_AGENT =
  "tailuge-reveal-kidols/1.0 (https://billiards.tailuge.workers.dev/reveal/)";

// How many category requests are in flight at once. Wikipedia is fine with this
// at our request rate; it is what keeps the walk to a few seconds. The cars deck
// asks for far more categories than the others and is the one that gets
// throttled, so the retry backoff above is what keeps a full run reliable.
const CONCURRENCY = 4;

// One deck per regional celebrity category, plus the Tokyo, Taipei and cars
// decks.
// `seeds` are the categories walked (verbatim Wikipedia names, without the
// "Category:" prefix); `exclude` is
// walked at depth 0 only and dropped, because the subcategory walk below the
// seeds reaches bands, groups and labels that are not people. `skip` drops
// individual articles that category membership cannot — mostly men who are
// categorised with their female counterparts. The pinned decks (cars, starwars,
// anime, manga) are the exception: they list `titles` instead, because "the
// dream cars" is not a category and no category holds exactly the films,
// manga or characters a player would recognise.
//
// Two optional fields apply to any deck. `keepOrder` skips the size/pageviews
// ranking and treats the authored list order as the rank, which a hand-ordered
// deck needs when those metrics do not track how well a player knows the subject
// (the anime deck would otherwise float the franchise entries to the hardest
// end). `names` maps an English article title to the native-script spelling of
// the name — used for the K-idols and 爱豆 decks — and changes only the card's
// text, not the wiki link or the ranking.
const DECKS = [
  {
    id: "korea",
    label: "South Korean celebrities",
    seeds: [
      "South Korean actresses",
      "South Korean film actresses",
      "South Korean television actresses",
      "21st-century South Korean actresses",
      "South Korean women singers",
      "South Korean women pop singers",
      "South Korean female idols",
      "South Korean female models",
      "South Korean women television presenters",
    ],
    exclude: [
      "South Korean men actors",
      "South Korean male models",
      "South Korean male musicians",
      "South Korean girl groups",
      "South Korean boy bands",
      "South Korean musical groups",
      "South Korean pop music groups",
      "K-pop music groups",
      "South Korean idol groups",
      "South Korean musical theatre actresses",
      "South Korean hip hop groups",
      "South Korean musical duos",
      "South Korean musical trios",
      "South Korean musical quartets",
      "South Korean musical quintets",
      "South Korean rock music groups",
      "South Korean record labels",
    ],
    skip: ["Choi Jin-sil"],
    // Native-script display names, keyed by the English article title. The
    // article title still drives the wiki link and the ranking; only the card's
    // text — on the back face and in the game's `card` param — is native.
    names: {
      "Kim Sae-ron": "김새론",
      "Moonbyul": "문별",
      "Irene (singer)": "아이린",
      "Han Ji-min": "한지민",
      "Miyeon": "미연",
      "Lee Hyori": "이효리",
      "Go Youn-jung": "고윤정",
      "Chung Ha": "청하",
      "Hyolyn": "효린",
      "Bae Doona": "배두나",
      "Bae Suzy": "배수지",
      "Choi Ye-na": "최예나",
      "Sulli": "설리",
      "Ha Ji-won": "하지원",
      "Han Hyo-joo": "한효주",
      "Yuju (singer)": "유주",
      "Hahm Eun-jung": "함은정",
      "Karina (South Korean singer)": "카리나",
      "Chuu": "츄",
      "CL (rapper)": "씨엘",
      "Gong Hyo-jin": "공효진",
      "Goo Hara": "구하라",
      "Soyeon": "소연",
      "Jung Eun-ji": "정은지",
      "Wendy (singer)": "웬디",
      "Rosé (singer)": "로제",
      "Kang Ji-young": "강지영",
      "Kim So-hyun": "김소현",
      "BoA": "보아",
      "Jisoo": "지수",
      "Jennie (singer)": "제니",
      "IU (entertainer)": "아이유",
    },
  },
  {
    // Taiwanese pop stars of either gender, ranked by the same article-size
    // default as the Korean deck. Seeded from the pop-family categories only
    // (pop, Mandopop, Hokkien pop, K-pop) rather than the wider
    // "Taiwanese singers" tree, so rock, folk and classical singers stay out.
    // Because the pop categories hold men and women side by side, both genders
    // arrive without a gender split; a person can also arrive through their
    // band's member subcategory ("F4 (band) members"), which is where most of
    // the boy-band and girl-group singers are filed. Walking the parent pop
    // category also reaches its three genre subcategories, so they are seeded
    // directly only to keep their own subcategories in the walk.
    id: "taiwan",
    label: "Taiwanese pop stars",
    seeds: [
      "Taiwanese pop singers",
      "Taiwanese Mandopop singers",
      "Taiwanese Hokkien pop singers",
      "Taiwanese K-pop singers",
    ],
    // The groups themselves, their labels, and the musical-theatre category
    // that the pop singers tree drags in. "Taiwanese musical quartets" and
    // "Taiwanese hip hop groups" do not exist as categories, so they are not
    // listed; a missing exclude is harmless, it just fetches nothing.
    exclude: [
      "Taiwanese boy bands",
      "Taiwanese girl groups",
      "Taiwanese musical groups",
      "Taiwanese pop music groups",
      "Taiwanese musical duos",
      "Taiwanese musical trios",
      "Taiwanese rock music groups",
      "Taiwanese record labels",
      "Taiwanese musical theatre actors",
    ],
    // A-yue (張震嶽), on the article "Chang Chen-yue": a headline Taiwanese
    // singer the pop-category walk misses because he is not filed under them.
    // `force` fetches the title directly and keeps it in the deck even when its
    // article size would not rank it inside the top LIMIT; redirected or
    // missing names are dropped, so a title with no article (or no image) can
    // be listed without breaking the run.
    force: ["Chang Chen-yue"],
  },
  {
    // Tokyo landmarks and buildings. Unlike the cars deck this is a real
    // category tree, so it walks rather than pinning titles. The seeds are the
    // content categories that actually hold landmark articles: "Tourist
    // attractions in Tokyo" carries the headline sights and, one level down,
    // the museums, parks, theatres, sports venues and palaces; the shrines and
    // temples sit two levels below it, so they are seeded directly. Skyscrapers
    // and office buildings are reached through their per-ward and skyscraper
    // subcategories at depth 1.
    id: "tokyo",
    label: "Tokyo landmarks",
    seeds: [
      "Tourist attractions in Tokyo",
      "Shinto shrines in Tokyo",
      "Buddhist temples in Tokyo",
      "Skyscrapers in Tokyo",
      "Office buildings in Tokyo",
      "Hotels in Tokyo",
      "Retail buildings in Tokyo",
    ],
    // "Tourist attractions in Tokyo" also files the city's natural features,
    // festivals and universities, and Akihabara is a shopping district rather
    // than a building. None of them belong in a deck of landmarks someone
    // recognises from a photo of the building itself.
    exclude: [
      "Lakes of Tokyo",
      "Mountains of Tokyo",
      "Rivers of Tokyo",
      "Festivals in Tokyo",
      "Universities and colleges in Tokyo",
      "Akihabara",
    ],
    // Historical events arrive through Edo Castle, which is itself skipped by
    // request (the palace grounds card is carried by the Imperial Palace
    // article instead), and the Izu Islands through the tourist categories, and
    // the anime fair through a venue. The Baseball Hall of Fame is a genuine
    // museum but its article is mostly inductee lists, so its size would float
    // it to the top of the deck ahead of the buildings themselves.
    skip: [
      "Sakuradamon incident (1932)",
      "Sakuradamon Incident (1860)",
      "Edo Castle",
      "Small Worlds Miniature Museum",
      "Ōoku",
      "Izu Islands",
      "Tokyo International Anime Fair",
      "Japanese Baseball Hall of Fame",
    ],
  },
  {
    // Taipei landmarks, buildings and tourist spots — deliberately
    // Taipei-centric: the island-wide trees were tried first and made an
    // islands deck, with Kinmen, Matsu, Penghu and the South China Sea
    // disputes swamping the city. Same shape as the tokyo deck: a real
    // category tree, walked at depth 1. "Tourist attractions in Taipei"
    // carries the headline sights and, one level down, the museums, parks,
    // gates, squares, sports venues, night markets and shopping malls;
    // "Buildings and structures in Taipei" reaches the hotels and offices.
    // The skyscrapers and the temples are seeded directly because their
    // categories sit one level too deep under those trees (office/hotel/
    // residential skyscrapers under "Skyscrapers in Taipei"; "Temples in
    // Taipei" under "Religious buildings and structures in Taipei").
    id: "taipei",
    label: "Taipei landmarks",
    seeds: [
      "Tourist attractions in Taipei",
      "Buildings and structures in Taipei",
      "Skyscrapers in Taipei",
      "Buddhist temples in Taipei",
      "Taoist temples in Taipei",
      "Night markets in Taipei",
    ],
    // Schools, hospitals, universities and libraries are buildings, but
    // nobody recognises them from their photos (the Rare Book Preservation
    // Society arrives through the libraries). Plain metro stations are the
    // same, so Taipei Main Station goes with them; Songshan Airport arrives
    // through the buildings tree.
    exclude: [
      "Schools in Taipei",
      "Hospitals in Taipei",
      "Universities and colleges in Taipei",
      "Libraries in Taipei",
      "Railway stations in Taipei",
      "Airports in Taiwan",
    ],
    // Events and phenomena that sit in the tourist category directly, with
    // no festival category to filter on. The "List of" index pages are
    // caught by SKIP_TITLE instead. Bishanyan (碧山巖) has no English
    // Wikipedia article to seed, and Huaxi Street night market is covered
    // by its article's other name, "Snake Alley (Taipei)".
    skip: [
      "Formoz Festival",
      "Taipei Marathon",
      "New Taipei City Wan Jin Shi Marathon",
      "Taipei New Year's Eve Party",
      "PokéPark",
      "Rainbow crossings in Taipei",
      "Taipei Grand Trail",
      // Zoo animals, a garden nobody guesses from a photo, and a diplomatic
      // office rather than a landmark.
      "Apostolic Nunciature to China",
      "Jiannan Butterfly Garden",
      "Tuan Tuan and Yuan Yuan",
      "Lin Wang",
    ],
  },
  {
    // The dream cars, pinned by article title. This is the one deck that is a
    // hand-written list rather than a category walk: Wikipedia has no category
    // for "the cars you wanted as a kid", and the per-marque "vehicles" trees
    // are full of runabouts and near-duplicate generation articles. A category
    // walk was tried first and produced 677 candidates of which the recognisable
    // handful was a small fraction.
    //
    // Names are the ones on the articles, not the colloquial ones: the R34
    // Skyline and the A80 Supra are both covered by the model article above, and
    // the FD RX-7 by "Mazda RX-7". "DeLorean DMC-12" is a redirect to
    // "DMC DeLorean" and keeps the name it was asked for.
    id: "cars",
    label: "Dream cars",
    titles: [
      "Nissan Skyline GT-R (R34)",
      "Toyota Supra",
      "Mazda RX-7",
      "Mitsubishi Lancer Evolution",
      "Subaru Impreza",
      "Honda NSX",
      "Nissan Silvia",
      "Toyota AE86",
      "Honda S2000",
      "Nissan 350Z",
      "Nissan 300ZX",
      "Mitsubishi Eclipse",
      "Toyota MR2",
      "Mazda RX-8",
      "Mitsubishi 3000GT",
      "Honda Civic Type R",
      "Ford Mustang",
      "Chevrolet Camaro",
      "Dodge Viper",
      "Dodge Charger",
      "Porsche 911",
      "Ferrari F40",
      "Ferrari Testarossa",
      "Lamborghini Countach",
      "Lamborghini Diablo",
      "Lamborghini Murciélago",
      "McLaren F1",
      "Ford GT",
      "BMW M3",
      "Audi Quattro",
      "Lancia Delta",
      "DeLorean DMC-12",
    ],
  },
  {
    // The Star Wars deck, pinned by article title like the cars deck: there is
    // no Wikipedia category for "the Star Wars things you recognise from a
    // photo", and the character/vehicle/creature trees are full of obscure
    // Legends-only entries. Names are the article titles; a redirect is fine
    // and keeps the name it was asked for (e.g. "X-wing fighter").
    //
    // Note: most character and vehicle articles carry a non-free (fair use)
    // image rather than a Commons one, so `data-image-license` and its friends
    // will usually be empty for this deck — the images are not reusable.
    id: "starwars",
    label: "Star Wars",
    // The <ul> this deck is pasted into in src/client/reveal/index.html, and the
    // id/mode the client's DECKS table in reveal.js registers it under.
    dataId: "starwars-data",
    titles: [
      "Darth Vader",
      "Yoda",
      "Chewbacca",
      "R2-D2",
      "C-3PO",
      "Jabba the Hutt",
      "Boba Fett",
      "K-2SO",
      "Palpatine",
      "Grogu",
      "BB-8",
      "IG-11",
      "Admiral Ackbar",
      "Ewok",
      "Jawa (Star Wars)",
      "Rancor",
      "Porg",
      "Death Star",
      "Millennium Falcon",
      "X-wing fighter",
      "TIE fighter",
      "AT-AT",
      "Star Destroyer",
      "Speeder bike",
      "Stormtrooper (Star Wars)",
      "Sarlacc",
      "Tauntaun",
      "Bantha",
      "Nexu",
      "Y-wing",
      "Kylo Ren",
      "IG-88",
      "Probe droid",
      "Jar Jar Binks",
      "Jango Fett",
      "Princess Leia",
      "Luke Skywalker",
      "Han Solo",
      "Obi-Wan Kenobi",
    ],
    // C-3PO's article has no lead image at all, and both droid articles redirect
    // to one generic "Droid (Star Wars)" photo, so those cards would otherwise
    // be dropped or show the wrong picture. These free Commons files stand in;
    // `--nonfree` is still needed for the rest of the deck. `images` is keyed by
    // the title asked for above.
    images: {
      "C-3PO": "File:Star Wars - C-3po.jpg",
      "IG-88": "File:IG-88.jpg",
      "Probe droid": "File:Probe droid Star Wars.png",
    },
  },
  {
    // Anime film posters, pinned by article title like the Star Wars deck:
    // Wikipedia has no category for "the anime films everyone knows", and the
    // per-studio filmographies are full of television series and shorts.
    //
    // Every card's picture is the film's poster from its article's lead image,
    // which means two things worth knowing before this deck is trusted:
    //
    //   * They are all **non-free** (fair use) — Wikipedia's rule for copyrighted
    //     covers. `--nonfree` is required to get any images at all, and none of
    //     these are freely licensed or reusable. The review page marks every
    //     one.
    //   * They are all **small** — roughly 250–320px wide. That is not a bug in
    //     this script: Wikipedia deliberately hosts low-resolution copies of
    //     non-free files, and its thumbnailer never upscales. The sister game's
    //     seed data otherwise uses 1280px sources, so these will look soft when
    //     the reveal canvas draws them large.
    //
    // Several of the most famous anime films have no poster on Wikipedia at
    // all — Akira, Howl's Moving Castle, Ghost in the Shell, Princess Kaguya,
    // Nausicaä and Only Yesterday have no lead image, and no other language wiki
    // has one either (checked: their articles carry logos only). So the deck is
    // built from the films that do have covers rather than the ones that are
    // most famous.
    //
    // `keepOrder` makes the list order the rank. Article size is a poor proxy
    // for how well a player knows a film — it would float the franchise entries
    // (Neon Genesis Evangelion, One Piece) to the hardest end — so the list
    // below is hand-ordered, most recognisable first.
    id: "anime",
    label: "Anime films",
    // The <ul> this deck is pasted into in src/client/reveal/index.html, and the
    // id/mode the client's DECKS table in reveal.js registers it under.
    dataId: "anime-data",
    keepOrder: true,
    titles: [
      // Easiest — the ones with an Oscar, a festival prize or a household name.
      "Spirited Away",
      "My Neighbor Totoro",
      "Princess Mononoke",
      "Your Name",
      "Grave of the Fireflies",
      "Kiki's Delivery Service",
      "Ponyo",
      "Castle in the Sky",
      "Evangelion: Death and Rebirth",
      "Weathering with You",
      "Suzume",
      // Middle — very well known, but you have to be into the medium.
      "One Piece Film: Red",
      "Whisper of the Heart",
      "Porco Rosso",
      "The Boy and the Heron",
      "Cardcaptor Sakura: The Movie",
      "The Girl Who Leapt Through Time (2006 film)",
      "Summer Wars",
      "Perfect Blue",
      "Tokyo Godfathers",
      "Metropolis (2001 film)",
      "Steamboy",
      // Hardest — recent releases and the deep cuts.
      "The First Slam Dunk",
      "Demon Slayer: Kimetsu no Yaiba the Movie: Mugen Train",
      "Jujutsu Kaisen 0",
      "Dragon Ball Super: Broly",
      "Tales from Earthsea",
      "The Cat Returns",
      "The Secret World of Arrietty",
      "Inu-Oh",
      "Sword of the Stranger",
      "Modest Heroes",
    ],
    // No `images` overrides: every card uses its article's own poster. The
    // override mechanism exists for the opposite case — an article whose lead
    // image is missing or is not the poster — and none of these need it.
  },
  {
    // Manga volumes, pinned by article title like the Star Wars and anime
    // decks: the card is the cover art from the manga's own Wikipedia article.
    // The titles are the exact article names behind the hand-checked wiki
    // links, so most resolve directly and the parenthesised ones (Dragon Ball,
    // Bleach, Slam Dunk, Akira, Berserk, Black Jack, Nana) point at the manga
    // article rather than the franchise or disambiguation page.
    //
    // Every cover is a **non-free** (fair-use) file on enwiki, so `--nonfree`
    // is required to get any images at all, and none of these covers are freely
    // licensed or reusable. The review page marks every one. As with the anime
    // deck they are small (Wikipedia hosts only a low-resolution copy of a
    // non-free cover).
    //
    // `keepOrder` makes the list order the rank: article size does not track how
    // well a player knows a manga, so the list below is hand-ordered, most
    // recognisable first (roughly the order the deck was authored in).
    id: "manga",
    label: "Manga",
    // The <ul> this deck is pasted into in src/client/reveal/index.html, and the
    // id/mode the client's DECKS table in reveal.js registers it under.
    dataId: "manga-data",
    keepOrder: true,
    titles: [
      "One Piece",
      "Dragon Ball (manga)",
      "Naruto",
      "Death Note",
      "Attack on Titan",
      "Demon Slayer: Kimetsu no Yaiba",
      "Sailor Moon",
      "Bleach (manga)",
      "Fullmetal Alchemist",
      "Case Closed",
      "Slam Dunk (manga)",
      "Yu-Gi-Oh!",
      "Doraemon",
      "Astro Boy",
      "Akira (manga)",
      "Berserk (manga)",
      "Inuyasha",
      "My Hero Academia",
      "Jujutsu Kaisen",
      "Chainsaw Man",
      "Spy × Family",
      "Initial D",
      "Black Jack (manga)",
      "Devilman",
      "Fist of the North Star",
      "Parasyte",
      "Tokyo Ghoul",
      "Hajime no Ippo",
      "Black Clover",
      "JoJo's Bizarre Adventure",
      "The Rose of Versailles",
      "Nana (manga)",
    ],
    // No `images` overrides: every card uses its article's own cover. If an
    // article turns out to carry no lead image (or the wrong one), add an entry
    // keyed by the title above, as the Star Wars deck does.
  },
  {
    // Famous Chinese women — actresses, singers and models — pinned by article
    // title like the cars and manga decks, because Wikipedia has no category of
    // "the Chinese women everyone recognises": the actress trees hold ~1400
    // articles with a long tail of provincial and child actresses, and the
    // mixed-gender "Chinese idols" category drags in men and groups.
    //
    // The list is the verified shortlist, ordered most recognisable first. It
    // was built by walking Chinese film/television actress categories, the
    // women-singer and female-model trees and "Chinese idols", filtering to
    // Wikidata P21=female and P31=human, and ranking by 60-day pageviews; the
    // first 28 are the household names, the last four are the models and K-pop
    // crossover that still rank high.
    //
    // Every lead image here is freely licensed on Commons, so unlike the anime
    // and manga decks this one needs no `--nonfree`. Taiwan is deliberately out
    // (it has its own deck), as are the foreign actresses who merely worked in
    // Hong Kong cinema (Katrina Kaif, Maggie Q, Adeline Rudolph) and the
    // political and business figures the categories also contain.
    //
    // Article titles that differ from the common name: "Yang Zi (actress)" is
    // not the disambiguation page, "Michele Reis" is spelled with one l, and
    // the parenthesised ordinary names (Bai Lu, Sun Qian, Li Qin, Shen Yue) are
    // needed to reach the actress rather than a similarly named page.
    id: "china",
    label: "Chinese actresses",
    // The <ul> this deck is pasted into in src/client/reveal/index.html, and the
    // id/mode the client's DECKS table in reveal.js registers it under.
    dataId: "china-data",
    keepOrder: true,
    titles: [
      // Easiest — known outside China.
      "Liu Yifei",
      "Yang Mi",
      "Zhao Lusi",
      "Shu Qi",
      "Li Bingbing",
      "Angelababy",
      "Zhao Liying",
      "Tian Xiwei",
      "Sun Qian (actress)",
      // Middle — very well known in Chinese-language drama and pop.
      "Bai Lu (actress)",
      "Tang Wei",
      "Zhao Wei",
      "Maggie Cheung",
      "Cecilia Cheung",
      "G.E.M.",
      "Ni Ni",
      "Zhou Dongyu",
      "Karen Mok",
      "Yang Zi (actress)",
      "Guan Xiaotong",
      "Ju Jingyi",
      // The younger generation: idol-show pop and the post-2015 film/TV leads.
      "Yang Chaoyue",
      "Cheng Xiao",
      "Zhang Zifeng",
      "Wang Churan",
      "Ouyang Nana",
      "Chen Duling",
      "Sammi Cheng",
      // Hardest — models and the K-pop crossover.
      "Liu Wen (model)",
      "Ningning",
      "Ming Xi",
      "Michele Reis",
    ],
    // Native-script display names, keyed by the English article title. Only the
    // card text changes; the article title still drives the wiki link and the
    // (hand-set) ranking.
    names: {
      "Liu Yifei": "刘亦菲",
      "Yang Mi": "杨幂",
      "Zhao Lusi": "赵露思",
      "Shu Qi": "舒淇",
      "Li Bingbing": "李冰冰",
      "Angelababy": "杨颖",
      "Zhao Liying": "赵丽颖",
      "Tian Xiwei": "田曦薇",
      "Sun Qian (actress)": "孙千",
      "Bai Lu (actress)": "白鹿",
      "Tang Wei": "汤唯",
      "Zhao Wei": "赵薇",
      "Maggie Cheung": "张曼玉",
      "Cecilia Cheung": "张柏芝",
      "G.E.M.": "邓紫棋",
      "Ni Ni": "倪妮",
      "Zhou Dongyu": "周冬雨",
      "Karen Mok": "莫文蔚",
      "Yang Zi (actress)": "杨紫",
      "Guan Xiaotong": "关晓彤",
      "Ju Jingyi": "鞠婧祎",
      "Yang Chaoyue": "杨超越",
      "Cheng Xiao": "程潇",
      "Zhang Zifeng": "张子枫",
      "Wang Churan": "王楚然",
      "Ouyang Nana": "欧阳娜娜",
      "Chen Duling": "陈都灵",
      "Sammi Cheng": "郑秀文",
      "Liu Wen (model)": "刘雯",
      "Ningning": "宁艺卓",
      "Ming Xi": "奚梦瑶",
      "Michele Reis": "李嘉欣",
    },
  },
  {
    // Cult films, pinned by article title like the anime and manga decks: no
    // Wikipedia category holds "the cult movies everyone recognises", and
    // walking "Cult films" drags in thousands of obscure regional and
    // direct-to-video entries. The list is the hand-checked shortlist, ordered
    // most recognisable first.
    //
    // Every card's picture is the film's poster from its own article's lead
    // image, which is a **non-free** (fair-use) file on enwiki, so `--nonfree`
    // is required to get any images at all and none of them are reusable. As
    // with the anime deck they are small (Wikipedia hosts only a low-resolution
    // copy of a non-free poster).
    //
    // `keepOrder` makes the list order the rank: article size says nothing about
    // how well a player knows a film. The parenthesised titles are the film
    // articles rather than the novel, song or franchise pages — "The Thing
    // (1982 film)", "Oldboy (2003 film)", "A Clockwork Orange (film)" — and
    // a title with no article or no lead image is skipped with a note rather
    // than breaking the run.
    id: "movies",
    label: "Cult movies",
    // The <ul> this deck is pasted into in src/client/reveal/index.html, and the
    // id/mode the client's DECKS table in reveal.js registers it under.
    dataId: "movies-data",
    keepOrder: true,
    titles: [
      // Easiest — the ones quoted at strangers.
      "The Big Lebowski",
      "Donnie Darko",
      "Pulp Fiction",
      "The Rocky Horror Picture Show",
      "Fear and Loathing in Las Vegas (film)",
      "Eraserhead",
      "Blade Runner",
      "Clerks (film)",
      "A Clockwork Orange (film)",
      "Trainspotting (film)",
      // Middle — the midnight-movie and video-shop canon.
      "Brazil (1985 film)",
      "The Warriors (film)",
      "Repo Man (film)",
      "The Wicker Man (1973 film)",
      "They Live",
      "The Crow (1994 film)",
      "Withnail and I",
      "Pink Flamingos",
      "Oldboy (2003 film)",
      "Akira (1988 film)",
      "Videodrome",
      "The Thing (1982 film)",
      // The comedies that found their audience on video.
      "Office Space",
      "Napoleon Dynamite",
      "Gummo",
      "The Fifth Element",
      "Evil Dead II",
      "Dazed and Confused (film)",
      // Hardest — the deep cuts. The Holy Mountain was in this list but its
      // enwiki article carries no lead image, so Battle Royale takes its slot.
      "Lost Highway (film)",
      "Bad Taste",
      "Battle Royale (film)",
      "Tetsuo: The Iron Man",
    ],
  },
  {
    // British Vogue cover models from 1969 on, read straight off the list
    // article instead of typed out: the page gains an issue every month, and the
    // image/licence pipeline already drops any name whose article has no lead
    // picture, so the deck stays correct as the list grows.
    //
    // The list runs back to 1940, where covers are mostly illustrations and
    // unlinked names; `fromYear` starts the pool at 1969. `keepOrder` then takes
    // the deck in issue order, so it reads as a run of covers from 1969 on
    // rather than a pageview leaderboard of everyone who ever appeared (which
    // floats Malala, Jacinda Ardern and the Beckham children above the models).
    //
    // Names repeat with different spellings and link forms ("Patti Boyd" and
    // "Pattie Boyd"), so the build keeps only the first card per resolved
    // article. `femalesOnly` drops the men (actors, musicians and designers
    // photographed beside the models) so the run keeps filling from further down
    // the list, and `skip` removes the specific faces the reviewer rejected.
    id: "vogue",
    label: "British Vogue covers",
    // The <ul> this deck is pasted into in src/client/reveal/index.html, and the
    // id/mode the client's DECKS table in reveal.js registers it under.
    dataId: "vogue-data",
    listPage: "List of British Vogue cover models",
    fromYear: 1969,
    keepOrder: true,
    femalesOnly: true,
    skip: [
      "Isabella Rossellini",
      "Kim Alexis",
      "Jerry Hall",
      "Susana Giménez",
      "Twiggy",
      "Anne, Princess Royal",
      "Moria Casán",
      "Dominique Sanda",
      "Jacqueline Bisset",
      "Bianca Jagger",
      "Anjelica Huston",
      "Liza Minnelli",
      "Britt Ekland",
      "Alan Bates",
      "Manolo Blahnik",
      // Covers the reviewer rejected. `skip` drops them so the run keeps
      // filling from further down the list without them.
      "Diana, Princess of Wales",
      "Marisa Berenson",
      "Uma Thurman",
    ],
  },
  {
    // Korean late-night food and street snacks — the things you order to a KTV
    // room or grab from a stall on the way to a billiard hall. Pinned by title
    // like the cars deck: no Wikipedia category holds "the food everyone wants at
    // midnight", and the "한국 요리" trees are mostly dishes rather than snacks.
    //
    // `wiki: "ko"` sizes the articles on, and links the cards to, Korean
    // Wikipedia, where every one of these has a native-language article. The
    // titles are therefore Korean, and the parenthesised redirects
    // (순대국밥 -> 순댓국, 김말이 -> 김말이튀김) are resolved by the API. The
    // `names` map only adds the romanised spelling next to the Korean on the
    // card face — the Korean name is what a player reads.
    //
    // `keepOrder` makes the authored order the rank, easiest first: article size
    // on kowiki says nothing about whether a foreign player knows 닭발, and it
    // would float the long encyclopedic entries (라면, 감자탕) above the snacks.
    //
    // Two duplicates are deliberately left out: 해물파전 redirects to 파전 and
    // 군만두 to 만두, so both would render the same article and the same photo as
    // the card above them. 족발, 삼겹살, 치킨, 양꼬치 and 주꾸미볶음 have no lead
    // image on kowiki at all, so they cannot be cards.
    id: "kfood",
    label: "야식 대잔치",
    dataId: "kfood-data",
    wiki: "ko",
    keepOrder: true,
    titles: [
      // Easiest — the ones the every-night delivery order is built from.
      "라면",
      "떡볶이",
      "김밥",
      "양념치킨",
      "순대",
      "짜장면",
      "만두",
      "부대찌개",
      "파전",
      "곱창",
      "닭발",
      "탕수육",
      // Middle — the rest of the late-night menu.
      "짬뽕",
      "김치찌개",
      "감자탕",
      "순대국밥",
      "닭갈비",
      "닭강정",
      "쫄면",
      "라볶이",
      "김치볶음밥",
      "계란말이",
      "두부김치",
      "골뱅이무침",
      // Hardest — the food you eat standing up on the way there.
      "어묵",
      "붕어빵",
      "호떡",
      "계란빵",
      "닭꼬치",
      "떡꼬치",
      "소떡소떡",
      "김말이",
    ],
    // The lead image on the 호떡 article is a fair-use file hosted on kowiki
    // (중국식 호떡.JPG), which cannot be reused. This Commons photo is freely
    // licensed and keeps the card usable.
    images: {
      호떡: "File:Hotteok.jpg",
    },
    names: {
      라면: "라면 (Ramyeon)",
      떡볶이: "떡볶이 (Tteokbokki)",
      김밥: "김밥 (Gimbap)",
      양념치킨: "양념치킨 (Yangnyeom Chicken)",
      순대: "순대 (Sundae)",
      짜장면: "짜장면 (Jajangmyeon)",
      만두: "만두 (Mandu)",
      부대찌개: "부대찌개 (Budae Jjigae)",
      파전: "파전 (Pajeon)",
      곱창: "곱창 (Gopchang)",
      닭발: "닭발 (Dakbal)",
      탕수육: "탕수육 (Tangsuyuk)",
      짬뽕: "짬뽕 (Jjamppong)",
      김치찌개: "김치찌개 (Kimchi Jjigae)",
      감자탕: "감자탕 (Gamjatang)",
      순대국밥: "순대국밥 (Sundae Gukbap)",
      닭갈비: "닭갈비 (Dakgalbi)",
      닭강정: "닭강정 (Dakgangjeong)",
      쫄면: "쫄면 (Jjolmyeon)",
      라볶이: "라볶이 (Rabokki)",
      김치볶음밥: "김치볶음밥 (Kimchi Bokkeumbap)",
      계란말이: "계란말이 (Gyeran Mari)",
      두부김치: "두부김치 (Dubu Kimchi)",
      골뱅이무침: "골뱅이무침 (Golbaengi Muchim)",
      어묵: "어묵 (Eomuk)",
      붕어빵: "붕어빵 (Bungeoppang)",
      호떡: "호떡 (Hotteok)",
      계란빵: "계란빵 (Gyeranppang)",
      닭꼬치: "닭꼬치 (Dak Kkochi)",
      떡꼬치: "떡꼬치 (Tteok Kkochi)",
      소떡소떡: "소떡소떡 (Sotteok Sotteok)",
      김말이: "김말이 (Gimmari)",
    },
  },
];

const SKIP_TITLE = /^(List of|Outline of|Index of)\b/i;

// Generation-specific articles are near-duplicate cards that nobody guesses from
// a picture, and the model trees are full of them: both the chassis codes
// ("Toyota Corolla (E210)", "Mazda MX-5 (ND)") and the spelled-out forms
// ("Honda Civic (eighth generation)", "Toyota RAV4 (second generation)").
const GENERATION_TITLE =
  /\((?:[A-Z]{1,3}\d{2,3}[A-Z]?|(?:[a-z]+ )?generation|(?:[a-z]+ )?series|phase \d|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)\)$/i;


const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i === -1 ? fallback : args[i + 1];
};

// Deck size and ranking metric the decks ship with: the 32 biggest articles by
// size, which each deck still emits in ascending data-rating order.
const DECK_IDS = argValue("--deck", DECKS.map((d) => d.id).join(","));
const DECK_LIST = DECK_IDS.split(",")
  .map((id) => id.trim())
  .filter(Boolean)
  .map((id) => {
    const deck = DECKS.find((d) => d.id === id);
    if (!deck) throw new Error(`--deck must be one of ${DECKS.map((d) => d.id).join(", ")}, got "${id}"`);
    return deck;
  });
const LIMIT = Number(argValue("--limit", 32));
const DEPTH = Number(argValue("--depth", 1));
const MIN_SCORE = Number(argValue("--min-score", 0));
const SORT_KEY = argValue("--sort", "bytes");
const AS_JSON = args.includes("--json");
const WITH_LICENCE = !args.includes("--no-licence");
// `pageimages` returns only freely licensed lead images unless asked otherwise.
// Facts-only subjects (landmarks, cars) are free on Commons, but
// fictional characters and ships are almost always fair-use files hosted on
// enwiki, so a deck of them needs this flag to have any images at all. Those
// images are NOT reusable — the review page marks every one.
const WITH_NONFREE = args.includes("--nonfree");

// Review page, served by nginx from /usr/share/nginx/html (see docker/Dockerfile).
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const OUT_FILE = resolve(
  SCRIPT_DIR,
  argValue("--out", "../docker/html/decks.html"),
);
const CREATED = new Date().toISOString().slice(0, 10);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Wikipedia throttles bursts, and the wider decks (the cars one walks a couple
// of thousand articles across dozens of categories) trip it often enough that a
// short fixed backoff is not enough: back off further each attempt and add
// jitter, so concurrent workers that were all throttled do not retry in lockstep
// and keep throttling each other.
async function api(params, { retries = 7, host = API } = {}) {
  const url = new URL(host);
  for (const [key, value] of Object.entries({
    format: "json",
    formatversion: "2",
    ...params,
  })) {
    url.searchParams.set(key, String(value));
  }
  for (let attempt = 0; attempt <= retries; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      });
    } catch (error) {
      if (attempt === retries) throw error;
      await sleep(backoff(attempt));
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      await sleep(backoff(attempt));
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return res.json();
  }
  throw new Error(`Gave up on ${url.searchParams.get("gcmtitle") ?? url}`);
}

const backoff = (attempt) =>
  Math.min(1500 * 2 ** attempt, 30000) + Math.random() * 750;

// pageimages appends ?utm_source=… tracking; the deck's URLs are bare, so drop it.
function cleanImageUrl(url) {
  if (!url) return null;
  const parsed = new URL(url);
  const kept = Array.from(parsed.searchParams).filter(
    ([key]) => !key.startsWith("utm_"),
  );
  parsed.search = kept.length ? `?${new URLSearchParams(kept)}` : "";
  return parsed.toString();
}

// Fair-use files live on enwiki (`upload.wikimedia.org/wikipedia/en/`); freely
// licensed ones are on Commons (`/wikipedia/commons/`).
const isNonFree = (url) => Boolean(url) && /\/wikipedia\/(?!commons\/)/.test(url);

function toRecord(page) {
  const source = page.thumbnail?.source ?? page.original?.source ?? null;
  return {
    name: page.title,
    image: cleanImageUrl(source),
    nonfree: isNonFree(source),
    // Commons file name, so the licence can be looked up from the file page.
    pageimage: page.pageimage ?? null,
    bytes: page.length ?? 0,
    views: Object.values(page.pageviews ?? {}).reduce((sum, n) => sum + n, 0),
    wikidata: page.pageprops?.wikibase_item ?? null,
    disambiguation: page.pageprops ? "disambiguation" in page.pageprops : false,
  };
}

// One category -> its article titles (+ records, when details are wanted) and its
// subcategories, paginating with gcmcontinue. Everything comes from this one call.
async function fetchCategory(name, withDetails) {
  const titles = [];
  const records = [];
  const subcats = [];
  let cont;
  do {
    const data = await api({
      action: "query",
      generator: "categorymembers",
      gcmtitle: `Category:${name}`,
      gcmtype: "page|subcat",
      gcmlimit: 500,
      // Without this, category members that are redirects score 0 views and 0
      // bytes, so redirect articles (DeLorean DMC-12 -> DMC DeLorean) silently
      // fall to the bottom of a --sort views deck.
      redirects: "1",
      ...(cont ? { gcmcontinue: cont } : {}),
      ...(withDetails
        ? {
            prop: "pageimages|info|pageviews|pageprops",
            piprop: "thumbnail|original|name",
            pithumbsize: 1280,
            ppprop: "disambiguation|wikibase_item",
            ...(WITH_NONFREE ? { pilicense: "any" } : {}),
          }
        : {}),
    });
    for (const page of data.query?.pages ?? []) {
      if (page.ns === 14) {
        subcats.push(page.title.replace(/^Category:/, ""));
      } else if (page.ns === 0) {
        titles.push(page.title);
        if (withDetails) records.push(toRecord(page));
      }
    }
    cont = data.continue?.gcmcontinue;
  } while (cont);
  return { titles, subcats, records };
}

async function mapLimit(items, limit, fn) {
  const results = Array.from({ length: items.length });
  let next = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(limit, items.length) },
      async () => {
        while (next < items.length) {
          const i = next++;
          results[i] = await fn(items[i]);
        }
      },
    ),
  );
  return results;
}

// Breadth-first walk, one level of categories at a time so a whole level is
// fetched concurrently. Returns records when `withDetails`, else just titles.
// Either way it returns a `sources` map of article title -> the categories it
// was found under, so the review page can show where a candidate came from.
async function walkCategories(seeds, maxDepth, { withDetails }) {
  const records = new Map();
  const titles = new Set();
  const sources = new Map();
  const visited = new Set();
  let wave = seeds.map((name) => ({ name, depth: 0 }));

  while (wave.length) {
    const level = wave.filter(({ name }) => !visited.has(name));
    for (const { name } of level) visited.add(name);
    wave = [];
    if (!level.length) break;

    const results = await mapLimit(level, CONCURRENCY, async ({ name, depth }) => {
      const res = await fetchCategory(name, withDetails);
      console.error(
        `  ${name}: ${res.titles.length} articles${depth < maxDepth ? `, ${res.subcats.length} subcategories` : ""}`,
      );
      return { ...res, depth, name };
    });

    for (const { depth, name, titles: t, subcats, records: r } of results) {
      for (const title of t) {
        titles.add(title);
        // A person can sit in several categories; keep them all, they are what
        // makes the review page's "found under" column worth reading.
        if (!sources.has(title)) sources.set(title, new Set());
        sources.get(title).add(name);
      }
      for (const record of r) records.set(record.name, record);
      if (depth < maxDepth) {
        for (const sub of subcats) wave.push({ name: sub, depth: depth + 1 });
      }
    }
  }

  if (withDetails) {
    for (const record of records.values()) {
      record.categories = [...(sources.get(record.name) ?? [])];
    }
    return [...records.values()];
  }
  return new Set(titles);
}

// Attribution metadata worth keeping. `Artist`/`Credit` come back as HTML, so
// they are flattened to text; `Restrictions` flags things like personality rights.
const LICENSE_FIELDS = [
  "LicenseShortName",
  "LicenseUrl",
  "UsageTerms",
  "Artist",
  "Credit",
  "AttributionRequired",
  "Restrictions",
];

// "File:Some_name.jpg" and "Some name.jpg" resolve to the same Commons file.
function fileKey(title) {
  const name = title.replace(/^File:/, "").replace(/_/g, " ").trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function stripHtml(value) {
  return String(value ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// One request per 50 images, run over the final selection only — the candidates
// that lost do not need attribution. Asked of Commons rather than
// en.wikipedia.org: the images all live on Commons, and enwiki's copy of the
// imageinfo is incomplete for some of them (it returns an empty
// LicenseShortName for Omega Bullhead.JPG where Commons says CC BY-SA 4.0), so
// a lookup there silently loses the attribution the licence requires.
async function fetchLicenses(records) {
  const names = new Set();
  for (const record of records) {
    if (record.pageimage) names.add(fileKey(record.pageimage));
  }
  const titles = [...names].map((name) => `File:${name}`);
  const byFile = new Map();

  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50);
    const data = await api(
      {
        action: "query",
        titles: batch.join("|"),
        prop: "imageinfo",
        iiprop: "extmetadata|user|url",
        iiextmetadatafilter: LICENSE_FIELDS.join("|"),
      },
      { host: COMMONS_API },
    );
    for (const page of data.query?.pages ?? []) {
      // A title can be a Commons redirect or a file that was since renamed; skip
      // only when there is no imageinfo to read at all.
      const info = page.imageinfo?.[0];
      if (!info) continue;
      const meta = info.extmetadata ?? {};
      const value = (key) => stripHtml(meta[key]?.value);
      const attribution = value("Artist") || value("Credit");
      byFile.set(fileKey(page.title), {
        license: value("LicenseShortName") || value("UsageTerms"),
        licenseUrl: value("LicenseUrl"),
        author: attribution.length > 120 ? `${attribution.slice(0, 117)}…` : attribution,
        page: info.descriptionurl ?? null,
        restrictions: value("Restrictions"),
      });
    }
    console.error(
      `  licences ${Math.min(i + 50, titles.length)}/${titles.length}`,
    );
  }
  return byFile;
}

const escapeHtml = (text) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const wikiUrl = (title, lang = "en") =>
  `https://${lang}.wikipedia.org/wiki/${encodeURI(title.replace(/ /g, "_"))}`;

// 0.1711 / 0.208 / 0.39 / 1 — four decimals, trailing zeros trimmed, like the seed data.
const formatRating = (rating) => String(Number(rating.toFixed(4)));

function renderHtml(entries, dataId = "challenge-data", lang = "en") {
  const blocks = entries.map((entry) => {
    // The card's text is the native name when the deck has one; the href stays
    // on the source article, which is also what the client derives the id from.
    const label = entry.native ?? entry.name;
    const attrs = [
      `                href="${escapeHtml(wikiUrl(entry.name, lang))}"`,
      `                data-image="${escapeHtml(entry.image)}"`,
      `                data-bytes="${entry.bytes}"`,
      `                data-views="${entry.views}"`,
      `                data-rating="${formatRating(entry.rating)}"`,
      `                data-created="${CREATED}"`,
    ];
    for (const [name, value] of [
      ["data-image-license", entry.license],
      ["data-image-license-url", entry.licenseUrl],
      ["data-image-author", entry.author],
      ["data-image-page", entry.page],
      ["data-image-restrictions", entry.restrictions],
    ]) {
      if (value) attrs.push(`                ${name}="${escapeHtml(value)}"`);
    }
    return `            <li>
              <a
${attrs.join("\n")}
                >${escapeHtml(label)}</a
              >
            </li>`;
  });
  return [`          <ul id="${dataId}">`, ...blocks, "          </ul>"].join("\n");
}

// One row per candidate, with everything a human needs to check it — the article,
// the image actually used, its licence/author, and the raw metrics the deck ranks
// on. Images are parked in data-src: the section script below only moves them to
// src when the deck section is opened, so a closed deck costs no image requests.
function renderRows(entries, lang = "en") {
  return entries
    .map((entry, i) => {
      const link = (href, text) =>
        href
          ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(text ?? href)}</a>`
          : `<span class="none">—</span>`;
      // One category is enough here — a person sits in several, and listing them
      // all just makes the column tall. Alphabetical keeps it stable across runs.
      const cat = [...(entry.categories ?? [])].sort()[0];
      const catCell = cat
        ? `<a href="https://en.wikipedia.org/wiki/Category:${encodeURI(cat.replace(/ /g, "_"))}" target="_blank" rel="noopener">${escapeHtml(cat)}</a>`
        : `<span class="none">—</span>`;
      return `      <tr>
        <td class="num">${i + 1}</td>
        <td class="name">${link(wikiUrl(entry.name, lang), entry.native ?? entry.name)}${entry.native ? ` <span class="none">${escapeHtml(entry.name)}</span>` : ""}</td>
        <td class="img">${entry.image ? `<a href="${escapeHtml(entry.image)}" target="_blank" rel="noopener"><img data-src="${escapeHtml(entry.image)}" alt="${escapeHtml(entry.name)}" width="64" height="64"></a>` : `<span class="none">—</span>`}</td>
        <td class="small">${catCell}</td>
        <td class="small">${entry.page ? `<a href="${escapeHtml(entry.page)}" target="_blank" rel="noopener" title="${escapeHtml(entry.pageimage ?? entry.page)}">🔗</a>` : ""}</td>
        <td class="small">${entry.nonfree ? `<span class="warn">non-free (fair use)</span>` : entry.license ? (entry.licenseUrl ? link(entry.licenseUrl, entry.license) : escapeHtml(entry.license)) : `<span class="none">—</span>`}</td>
        <td class="small">${escapeHtml(entry.author ?? "") || `<span class="none">—</span>`}</td>
        <td class="small">${entry.restrictions ? `<span class="warn">${escapeHtml(entry.restrictions)}</span>` : ""}</td>
        <td class="num">${entry.bytes.toLocaleString("en")}</td>
        <td class="num">${entry.views.toLocaleString("en")}</td>
        <td class="num">${formatRating(entry.rating)}</td>
      </tr>`;
    })
    .join("\n");
}

function renderDeck(deck, { metric, minScore, depth }) {
  const lang = deck.wiki ?? "en";
  const nonfree = deck.entries.filter((entry) => entry.nonfree).length;
  return `<details class="deck" id="${deck.id}">
  <summary>${escapeHtml(deck.label)} — ${deck.entries.length} entries</summary>
  <p class="meta">generated ${CREATED} · ranked by ${escapeHtml(metric)} · depth ${depth}${minScore ? ` · min score ${minScore}` : ""}${nonfree ? ` · <span class="warn">${nonfree} non-free image${nonfree === 1 ? "" : "s"}</span>` : ""}</p>
  <table>
    <thead>
      <tr>
        <th class="num">#</th><th>article</th><th>image</th><th>found under</th><th>file page</th>
        <th>licence</th><th>author</th><th>restrictions</th>
        <th class="num">bytes</th><th class="num">views</th><th class="num">rating</th>
      </tr>
    </thead>      <tbody>
${renderRows(deck.entries, lang)}
    </tbody>
  </table>
  <details>
    <summary>Deck markup — paste into <code>&lt;ul id="${deck.dataId ?? "challenge-data"}"&gt;</code> in <code>src/client/reveal/index.html</code></summary>
    <pre>${escapeHtml(renderHtml(deck.entries, deck.dataId, lang))}</pre>
  </details>
</details>`;
}

// Standalone review page: one collapsed section per deck, served by nginx from
// /decks.html.
function renderReviewPage(decks, { metric, minScore, depth }) {
  const total = decks.reduce((sum, deck) => sum + deck.entries.length, 0);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reveal deck candidates</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 14px/1.5 system-ui, sans-serif; margin: 1.5rem; }
  h1 { font-size: 1.25rem; }
  p.meta { opacity: 0.7; margin: 0 0 0.5rem; font-size: 0.85rem; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border-bottom: 1px solid #8884; padding: 0.35rem 0.5rem; text-align: left; vertical-align: middle; }
  td.name { white-space: nowrap; }
  th { position: sticky; top: 0; background: Canvas; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  td.small { font-size: 0.8rem; max-width: 22rem; overflow-wrap: anywhere; }
  td.img img { object-fit: cover; border-radius: 4px; }
  .none { opacity: 0.4; }
  .warn { color: #c60; }
  details.deck { margin-bottom: 1.5rem; }
  details.deck > summary { font-size: 1.1rem; font-weight: 600; cursor: pointer; }
  details { margin-top: 1rem; }
  pre { white-space: pre; overflow-x: auto; background: #8881; padding: 0.75rem; }
</style>
</head>
<body>
<h1>Reveal deck candidates</h1>
<p class="meta">${total} entries across ${decks.length} ${decks.length === 1 ? "deck" : "decks"} · generated ${CREATED}</p>
${decks.map((deck) => renderDeck(deck, { metric, minScore, depth })).join("\n")}
<script>
  // Images sit in data-src until their section is opened, so a deck nobody looks
  // at costs nothing.
  for (const section of document.querySelectorAll("details.deck")) {
    section.addEventListener("toggle", () => {
      if (!section.open) return;
      for (const img of section.querySelectorAll("img[data-src]")) {
        img.src = img.dataset.src;
        img.removeAttribute("data-src");
      }
    });
  }
</script>
</body>
</html>
`;
}

// A pinned deck can name a Commons file for a title whose own article has no
// useful lead image — the C-3PO article carries no picture at all, and the
// droid articles (IG-88, Probe droid) all redirect to one generic "Droid (Star
// Wars)" photo. An override is the only way to give those cards a picture, and
// because it is a Commons file it also dodges the fair-use problem that plagues
// the rest of the Star Wars deck.
async function fetchOverrideImages(overrides) {
  const out = new Map();
  const entries = Object.entries(overrides ?? {});
  if (!entries.length) return out;
  const data = await api(
    {
      action: "query",
      titles: entries.map(([, file]) => file).join("|"),
      prop: "imageinfo",
      iiprop: "url",
      iiurlwidth: 1280,
    },
    { host: COMMONS_API },
  );
  const byFile = new Map();
  for (const page of data.query?.pages ?? []) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    byFile.set(fileKey(page.title), cleanImageUrl(info.thumburl ?? info.url));
  }
  for (const [title, file] of entries) {
    const image = byFile.get(fileKey(file));
    if (image) out.set(title, { image, pageimage: fileKey(file), overridden: true });
  }
  return out;
}

// `sex or gender` (P21) on Wikidata; Q6581072 is female. A cover list mixes the
// models with the actors, musicians and designers they were photographed beside,
// so the gender comes from Wikidata rather than from a hand-kept list of names.
async function femaleWikidata(records) {
  const ids = [...new Set(records.map((record) => record.wikidata).filter(Boolean))];
  const female = new Set();
  for (let i = 0; i < ids.length; i += 50) {
    const data = await api(
      {
        action: "wbgetentities",
        ids: ids.slice(i, i + 50).join("|"),
        props: "claims",
      },
      { host: WIKIDATA_API },
    );
    for (const [id, entity] of Object.entries(data.entities ?? {})) {
      const gender = entity.claims?.P21?.[0]?.mainsnak?.datavalue?.value?.id;
      if (gender === "Q6581072") female.add(id);
    }
    console.error(`  gender ${Math.min(i + 50, ids.length)}/${ids.length}`);
  }
  return female;
}

// A deck given `listPage` is sourced from a Wikipedia list article: its wikitext
// is parsed for the names in each issue row, from `fromYear` on, in the order
// they appear. Only linked names become candidates — an unlinked cover credit
// has no article to fetch an image or a rating from.
async function fetchListTitles(page, fromYear) {
  const data = await api({ action: "parse", page, prop: "wikitext" });
  const titles = [];
  const seen = new Set();
  let year = 0;
  for (const line of data.parse?.wikitext?.split("\n") ?? []) {
    const heading = line.match(/^===\s*(\d{4})\s*===\s*$/);
    if (heading) {
      year = Number(heading[1]);
      continue;
    }
    if (year < fromYear) continue;
    // One issue per row: `| January || models || photographer`, where the model
    // cell can hold several names joined by <br>. Splitting on `||` keeps the
    // photographer out; a piped link `[[Patti Boyd|Pattie Boyd]]` contributes
    // only its target, because that is what the article is called.
    const row = line.match(/^\|\s*[^|]+?\s*\|\|(.*)$/);
    if (!row) continue;
    const models = row[1].split("||")[0];
    for (const link of models.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
      const title = link[1].trim();
      if (!title || seen.has(title)) continue;
      seen.add(title);
      titles.push(title);
    }
  }
  return titles;
}

// A deck given `titles` is a fixed, hand-picked list rather than a category
// walk: the titles are fetched directly in one batched call. This is the only
// way to get a deck of specific models, because Wikipedia has no category that
// holds "the good cars" — the per-marque trees are full of runabouts and
// generation duplicates. `redirects` is set so a requested name that is a
// redirect resolves to its article, and so pageviews are populated at all.
//
async function fetchTitles(titles, overrides, lang = "en") {
  const byName = new Map();
  let cont;
  do {
    const data = await api(
      {
        action: "query",
        titles: titles.join("|"),
        redirects: "1",
        prop: "pageimages|info|pageviews|pageprops",
        piprop: "thumbnail|original|name",
        pithumbsize: 1280,
        ppprop: "disambiguation|wikibase_item",
        ...(WITH_NONFREE ? { pilicense: "any" } : {}),
        ...(cont ? { continue: cont } : {}),
      },
      { host: wikiApi(lang) },
    );
    // Follow the normalisation/redirect chain from each requested name to the
    // page it lands on, so "DeLorean DMC-12" is credited to the "DMC DeLorean"
    // it resolves to. Walking per requested title (rather than reverse-mapping
    // the pages) is what lets several names share one target article — IG-88
    // and Probe droid both redirect to "Droid (Star Wars)".
    const next = new Map();
    for (const entry of data.query?.normalized ?? []) next.set(entry.from, entry.to);
    for (const entry of data.query?.redirects ?? []) next.set(entry.from, entry.to);
    const byPage = new Map();
    for (const page of data.query?.pages ?? []) byPage.set(page.title, page);
    const follow = (title) => {
      let current = title;
      for (let hop = 0; hop < 5; hop++) {
        const step = next.get(current);
        if (!step || step === current) break;
        current = step;
      }
      return current;
    };
    for (const asked of titles) {
      const page = byPage.get(follow(asked));
      // A title with no article comes back as a `missing` placeholder rather
      // than being left out of `pages`. Recording it would produce an empty
      // record that looks found, so the card would be reported as having no
      // image rather than as a title that does not exist.
      if (page && !page.missing) byName.set(asked, { ...toRecord(page), asked });
    }
    cont = data.continue?.continue;
  } while (cont);
  const resolvedOverrides = await fetchOverrideImages(overrides);
  // An override is authoritative: it exists because the deck author picked that
  // specific picture, so it wins even when the article has some generic image.
  // `fetchOverrideImages` reads them from Commons, so an override is always
  // freely licensed — clear `nonfree`, which otherwise still describes the
  // fair-use lead image the override just replaced, and the review page would
  // flag the card as unusable.
  for (const [title, info] of resolvedOverrides) {
    const record = byName.get(title);
    if (record) Object.assign(record, info, { nonfree: false });
  }
  return byName;
}

// A deck's optional `names` map gives a card its native-script text; the article
// title it is keyed by still drives the wiki link and the ranking.
const nativeName = (deck, person) =>
  deck.names?.[person.name] ?? deck.names?.[person.asked] ?? null;

async function buildDeck(deck) {
  console.error(`\n=== ${deck.label} ===`);

  let candidates;
  let found = 0;
  let excluded = 0;
  // A deck is either pinned (`titles`) or read from a list article
  // (`listPage`); turning the list into titles first means both share the same
  // fetch, skip and sort pipeline below.
  const pinned = deck.titles
    ? deck.titles
    : deck.listPage
      ? await fetchListTitles(deck.listPage, deck.fromYear ?? 0)
      : null;
  if (pinned) {
    console.error(
      `Fetching ${pinned.length} ${deck.listPage ? `titles from ${deck.listPage}` : "pinned titles"}…`,
    );
    // The API takes 50 titles per call and a list article runs to hundreds.
    const found = new Map();
    for (let i = 0; i < pinned.length; i += 50) {
      const batch = await fetchTitles(
        pinned.slice(i, i + 50),
        deck.images,
        deck.wiki,
      );
      for (const [asked, person] of batch) found.set(asked, person);
    }
    candidates = [];
    const articles = new Set();
    for (const title of pinned) {
      const person = found.get(title);
      if (!person) {
        console.error(`  no such article: ${title}`);
        continue;
      }
      if (!person.image) {
        console.error(`  no image: ${title}`);
        continue;
      }
      // A list names one person twice under different spellings ("Patti Boyd"
      // and "Pattie Boyd"), which resolve to one article and would otherwise
      // be two identical cards. Pinned decks are untouched by this.
      if (deck.listPage && articles.has(person.name)) continue;
      articles.add(person.name);
      if ((deck.skip ?? []).includes(person.asked)) continue;
      if (person[SORT_KEY] < MIN_SCORE) continue;
      // Keep the name that was asked for, so the card reads the way the deck
      // was written rather than whatever the redirect resolved to.
      candidates.push({ ...person, name: person.asked });
    }
  } else {
    console.error(`Collecting people (depth ${DEPTH}, ${CONCURRENCY} at a time)…`);
    const people = await walkCategories(deck.seeds, DEPTH, {
      withDetails: true,
    });

    console.error(`\nCollecting groups and labels to exclude…`);
    const groups = await walkCategories(deck.exclude, 0, {
      withDetails: false,
    });

    candidates = people
      .filter(
        (person) =>
          !groups.has(person.name) &&
          person.image &&
          !person.disambiguation &&
          !SKIP_TITLE.test(person.name) &&
          !GENERATION_TITLE.test(person.name) &&
          !(deck.skip ?? []).includes(person.name) &&
          person[SORT_KEY] >= MIN_SCORE,
      )
      .sort((a, b) => b[SORT_KEY] - a[SORT_KEY]);
    found = people.length;
    excluded = groups.size;

    // Titles the walk missed, fetched directly and marked so the selection
    // below keeps them in the deck whatever they rank. A name already reached
    // by the walk is marked rather than duplicated.
    if (deck.force?.length) {
      console.error(`\nForcing in ${deck.force.length} title(s)…`);
      const forced = await fetchTitles(deck.force);
      for (const title of deck.force) {
        const person = forced.get(title);
        if (!person) {
          console.error(`  no such article: ${title}`);
          continue;
        }
        if (!person.image) {
          console.error(`  no image: ${title}`);
          continue;
        }
        if ((deck.skip ?? []).includes(person.asked)) continue;
        const existing = candidates.find((c) => c.name === person.asked);
        if (existing) {
          existing.forced = true;
          continue;
        }
        candidates.push({ ...person, name: person.asked, forced: true });
      }
    }
  }

  // A list covers everyone who was ever on a cover; a deck of women drops the
  // men before the LIMIT slice so the run keeps filling from further down.
  if (deck.femalesOnly) {
    const female = await femaleWikidata(candidates);
    candidates = candidates.filter((person) => female.has(person.wikidata));
  }

  if (!candidates.length) throw new Error(`${deck.label}: no candidates with an image found`);

  // `keepOrder` skips the size/pageviews ranking: the deck is already authored
  // easiest-first, and for a hand-ordered deck the size/pageviews ranking does
  // not track how well a player knows the subject, so ranking would be noise
  // (and reversing the list would scramble it).
  const ranked = deck.keepOrder
    ? candidates
    : candidates.sort((a, b) => b[SORT_KEY] - a[SORT_KEY]);
  const selected = ranked.slice(0, LIMIT);
  // A forced title that did not rank high enough displaces the weakest
  // non-forced entries instead of being dropped by the LIMIT slice.
  const missing = ranked.filter((c) => c.forced && !selected.includes(c));
  if (missing.length) {
    selected.splice(Math.max(selected.length - missing.length, 0), missing.length, ...missing);
  }
  const max = selected[0][SORT_KEY] || 1;

  let byFile = new Map();
  if (WITH_LICENCE) {
    console.error(`\nFetching image licences…`);
    byFile = await fetchLicenses(selected);
  }

  const withLicence = selected.map((person) => ({
    ...person,
    ...byFile.get(fileKey(person.pageimage ?? "")),
  }));
  // The deck is authored in ascending data-rating order, so reverse the ranking
  // — unless the deck kept its own order, where list position is the rank and
  // data-rating has to be derived from it rather than from the metrics.
  const entries = deck.keepOrder
    ? withLicence.map((person, i) => ({
        ...person,
        native: nativeName(deck, person),
        rating: withLicence.length < 2 ? 1 : (i + 1) / withLicence.length,
      }))
    : withLicence
        .map((person) => ({
          ...person,
          native: nativeName(deck, person),
          rating: Math.min(person[SORT_KEY] / max, 1),
        }))
        .reverse();

  const metric = SORT_KEY === "views" ? "60-day pageviews" : "article size";
  const how = pinned
    ? deck.listPage
      ? `${pinned.length} titles from ${deck.listPage}`
      : `${pinned.length} pinned titles`
    : `${found} people -> ${excluded} excluded`;
  console.error(`${how} -> ${entries.length} entries with image/wiki, ranked by ${metric}`);
  return { ...deck, entries };
}

async function main() {
  if (!["views", "bytes"].includes(SORT_KEY)) {
    throw new Error(`--sort must be "views" or "bytes", got "${SORT_KEY}"`);
  }

  const built = [];
  for (const deck of DECK_LIST) built.push(await buildDeck(deck));

  if (AS_JSON) {
    console.log(
      JSON.stringify(
        built.length === 1 ? built[0].entries : Object.fromEntries(built.map((d) => [d.id, d.entries])),
        null,
        2,
      ),
    );
    return;
  }

  const metric = SORT_KEY === "views" ? "60-day pageviews" : "article size";
  await mkdir(dirname(OUT_FILE), { recursive: true });
  await writeFile(OUT_FILE, renderReviewPage(built, { metric, minScore: MIN_SCORE, depth: DEPTH }));
  console.error(
    `\nWrote ${built.length} ${built.length === 1 ? "deck" : "decks"}, ${built.reduce((n, d) => n + d.entries.length, 0)} entries to ${OUT_FILE}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
