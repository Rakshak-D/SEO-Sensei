"""Crawl the fictional Saltmarsh Ferries site with the real engine.

The landing page and the example workspace replay this output, so every figure
they show was produced by the same code that reads a visitor's site. Run from
the repository root after changing the crawler or the site text:

    python -m tools.build_example_site
"""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from urllib.parse import urlsplit

from backend.app.config import Settings
from backend.app.security.errors import FetchErrorCode
from backend.app.security.fetcher import FetchResult
from backend.app.site.crawler import SiteCrawler


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "web" / "public" / "fixtures" / "saltmarsh.json"
ORIGIN = "https://saltmarsh.example"
BRAND = "Saltmarsh Ferries"

NAV = [
    ("/islands/", "Islands"),
    ("/routes/", "Routes"),
    ("/timetables/", "Timetables"),
    ("/tickets/", "Tickets"),
    ("/journal/", "Journal"),
    ("/help/", "Help"),
]
FOOTER = [("/help/contact/", "Contact"), ("/help/accessibility/", "Accessibility"), ("/account/", "My account")]

# path: (title, description, h1, paragraphs). Links use [text](/path/).
Page = tuple[str, str, str, list[str]]

PAGES: dict[str, Page] = {
    "/": (
        "Saltmarsh Ferries: boats to the five western islands",
        "Ferries from Port Ansel to Skerra, Holm, Little Tarn, Vessay and Gull Rock. Check sailings, fares and what to bring.",
        "Five islands, one harbour",
        [
            "Our boats leave Port Ansel for Skerra, Holm, Little Tarn, Vessay and Gull Rock from the first light sailing until the evening tide.",
            "Start with [the islands](/islands/) if you are still choosing, or go to [today's fares](/fares/) if you already know where you are headed.",
            "Crossings take between twenty minutes and two hours. The [summer timetable](/timetables/summer/) runs from May to September.",
            "New this year: the [night boat](/routes/night-boat/) to Vessay, timed for the dawn chorus.",
        ],
    ),
    "/islands/": (
        "The five western islands and how to choose between them",
        "Compare Skerra, Holm, Little Tarn, Vessay and Gull Rock by crossing time, places to stay and what there is to do.",
        "The islands",
        [
            "Each island has its own harbour and its own pace. Two have shops, three have somewhere to sleep, and one has neither.",
            "[Skerra](/islands/skerra/) is the largest, with the best sand. [Holm](/islands/holm/) has the lighthouse and the only pub.",
            "[Little Tarn](/islands/little-tarn/) is an easy day trip with children. [Vessay](/islands/vessay/) is for birds and quiet.",
            "[Gull Rock](/islands/gull-rock/) has no landing in a westerly wind, so keep the day loose.",
        ],
    ),
    "/islands/skerra/": (
        "Skerra: beaches, walks and where to stay",
        "Skerra is the largest of the five islands, forty minutes from Port Ansel, with three beaches, a shop and two guesthouses.",
        "Skerra",
        [
            "Skerra is forty minutes from Port Ansel and the island most people mean when they say the islands.",
            "The shop opens when the first boat arrives and shuts when the last one leaves. There is no cash machine.",
            "Most visitors come for [the beaches](/islands/skerra/beaches/). Stay longer and [walk the ridge](/islands/skerra/walking/).",
            "An older page about [getting to Skerra by car](/islands/skera/) has moved to the vehicles section.",
        ],
    ),
    "/islands/skerra/beaches/": (
        "Skerra beaches: which one to pick for the wind",
        "Three beaches on Skerra, and which is sheltered on the day you visit. Includes the walk from the harbour to each.",
        "Skerra beaches",
        [
            "North Sand is the long one on the postcards. In a southerly it is the calmest water on the island.",
            "The Cut is ten minutes from the harbour and shelters you from everything except an east wind.",
            "Far Bay takes an hour on foot. Carry water, because there is none between the last house and the sand.",
        ],
    ),
    "/islands/skerra/walking/": (
        "Walking on Skerra: the ridge path and the shore loop",
        "Two marked walks on Skerra with distances, surfaces and the last boat to aim for if you start at noon.",
        "Walking on Skerra",
        [
            "The ridge path climbs from the harbour to the cairn and takes about two hours there and back.",
            "The shore loop is flatter and longer. It crosses two stiles and one stream that is only a problem after rain.",
            "Start either walk by noon if you need the evening boat.",
        ],
    ),
    "/islands/holm/": (
        "Holm: the lighthouse island",
        "Holm has a working lighthouse, the only pub in the islands and a harbour you can land at in nearly any weather.",
        "Holm",
        [
            "Holm sits close in, twenty-five minutes from the mainland, and its harbour faces away from the weather.",
            "The [lighthouse](/islands/holm/lighthouse/) opens to visitors on most afternoons between April and October.",
            "The pub serves food until eight. Book ahead on regatta weekend.",
        ],
    ),
    "/islands/holm/lighthouse/": (
        "Holm lighthouse opening times and tours",
        "When Holm lighthouse is open, how many steps there are and how to join a tour with one of the keepers.",
        "Holm lighthouse",
        [
            "There are 142 steps and no lift. Tours leave on the hour while the flag is up.",
            "The lamp room holds eight people, so tours fill early on Saturdays.",
            "If the steps are too much, the ground floor has the old lens and a film about the last keepers.",
        ],
    ),
    "/islands/little-tarn/": (
        "Little Tarn: an easy day trip with children",
        "Little Tarn is flat, small and twenty minutes from Port Ansel, with a rock-pool beach and a cafe by the slipway.",
        "Little Tarn",
        [
            "You can walk round Little Tarn in an hour, including a stop for every crab.",
            "The cafe by the slipway opens from the first boat. Rock pools are best in the two hours after low water.",
            "Pushchairs manage the whole path except the last stretch by the old chapel.",
        ],
    ),
    "/islands/vessay/": (
        "Vessay: seabirds, silence and one bothy",
        "Vessay is the furthest island we serve, known for its seabird cliffs. Two sailings a week and one place to sleep.",
        "Vessay",
        [
            "Vessay is two hours out and has no shop, no signal and no crowd.",
            "The [bird reserve](/islands/vessay/bird-reserve/) covers the western half. The bothy sleeps six and must be booked.",
            "Boats run twice a week in summer and only by arrangement after October.",
        ],
    ),
    "/islands/vessay/bird-reserve/": (
        "Vessay bird reserve: what nests where, and when",
        "Puffins, guillemots and storm petrels on Vessay, with the months to see each and the paths that stay open.",
        "Vessay bird reserve",
        [
            "Puffins arrive in April and are gone by early August. Guillemots keep the lower ledges until July.",
            "The cliff path closes from May to mid July while the birds are on eggs. The warden posts changes at the bothy.",
            "Storm petrels come ashore after dark, which is what the night boat was made for.",
        ],
    ),
    "/islands/gull-rock/": (
        "Gull Rock: landing conditions and what to expect",
        "Gull Rock can only be landed at in calm weather. How we decide, and what happens to your ticket if we turn back.",
        "Gull Rock",
        [
            "There is no harbour on Gull Rock, just a step cut in the stone. The skipper decides on the day.",
            "If we cannot land we circle the rock and bring you home, and half your fare comes back.",
            "Wear shoes with grip. The step is wet even in August.",
        ],
    ),
    "/routes/": (
        "Ferry routes from Port Ansel and between the islands",
        "All six Saltmarsh routes with crossing times, the boat that runs them and how many sailings there are each week.",
        "Routes",
        [
            "Four routes leave from Port Ansel and two run between the islands.",
            "From the mainland: [Skerra](/routes/port-ansel-skerra/), [Holm](/routes/port-ansel-holm/), [Little Tarn](/routes/port-ansel-little-tarn/) and [Gull Rock](/routes/port-ansel-gull-rock/).",
            "Between islands: [Skerra to Vessay](/routes/skerra-vessay/). After dark: the [night boat](/routes/night-boat/).",
        ],
    ),
    "/routes/port-ansel-skerra/": (
        "Port Ansel to Skerra ferry: crossing time and boats",
        "The Port Ansel to Skerra ferry takes forty minutes and sails up to nine times a day in summer. Vehicles carried.",
        "Port Ansel to Skerra",
        [
            "The Marram runs this route all year. She carries 180 passengers and 22 cars.",
            "Foot passengers should be at the pier ten minutes before sailing, drivers thirty.",
            "The crossing is sheltered for the first half. If you are a poor sailor, sit low and near the middle.",
        ],
    ),
    "/routes/port-ansel-holm/": (
        "Port Ansel to Holm ferry: crossing time and boats",
        "The Port Ansel to Holm ferry takes twenty-five minutes. Foot passengers and bikes only, up to seven sailings a day.",
        "Port Ansel to Holm",
        [
            "The Samphire makes this crossing in twenty-five minutes. She takes 90 people and a dozen bikes.",
            "There are no cars on Holm, so leave yours in the long-stay field above the pier.",
            "The last boat back waits for the final lighthouse tour on Saturdays.",
        ],
    ),
    "/routes/port-ansel-little-tarn/": (
        "Port Ansel to Little Tarn ferry: crossing time and boats",
        "The Port Ansel to Little Tarn ferry takes twenty minutes, hourly from ten until five between May and September.",
        "Port Ansel to Little Tarn",
        [
            "The shortest crossing we run. The Samphire leaves on the hour and turns round in ten minutes.",
            "Pushchairs and wheelchairs board on the level at both ends except at very low water.",
            "Out of season the route runs at weekends only.",
        ],
    ),
    "/routes/port-ansel-gull-rock/": (
        "Port Ansel to Gull Rock: landing trips",
        "Landing trips to Gull Rock run on calm days between June and August. Twelve places, booked by phone the day before.",
        "Port Ansel to Gull Rock",
        [
            "The Sea Aster takes twelve people and goes only when the swell is under half a metre.",
            "Phone the harbour office after four the day before. We will tell you honestly what we think of the chances.",
            "Allow three hours from pier to pier.",
        ],
    ),
    "/routes/skerra-vessay/": (
        "Skerra to Vessay ferry: the long crossing",
        "The Skerra to Vessay ferry sails on Tuesdays and Fridays and takes an hour and twenty minutes each way.",
        "Skerra to Vessay",
        [
            "This is open water and it feels like it. The boat goes out on Tuesday and Friday mornings and waits four hours.",
            "Bring food for the day. If the weather turns you may be on Vessay until the next sailing.",
            "Book before you leave the mainland. Tell us if you plan to stay at the bothy.",
        ],
    ),
    "/routes/night-boat/": (
        "The night boat to Vessay",
        "Leave Port Ansel at eleven, listen for storm petrels off Vessay and be ashore for the dawn chorus.",
        "The night boat",
        [
            "Eight sailings a year, around the new moon, from late May to the end of July.",
            "You leave at eleven at night and land at first light. There is soup. There are not enough blankets, so bring one.",
            "The warden meets the boat and walks you to the cliffs.",
        ],
    ),
    "/timetables/": (
        "Timetables",
        "Sailing times by season.",
        "Timetables",
        [
            "Choose a season. Times change twice a year, at Easter and at the end of September.",
            "[Summer](/timetables/summer/), [winter](/timetables/winter/) and [Easter](/timetables/easter/).",
        ],
    ),
    "/timetables/summer/": (
        "Timetable | Saltmarsh Ferries",
        "Sailing times by season.",
        "Summer timetable",
        [
            "Valid from the first Saturday in May to the last Sunday in September.",
            "By island: [Skerra](/timetables/summer/skerra/), [Holm](/timetables/summer/holm/), [Little Tarn](/timetables/summer/little-tarn/) and [Vessay](/timetables/summer/vessay/).",
        ],
    ),
    "/timetables/summer/skerra/": (
        "Timetable | Saltmarsh Ferries",
        "Sailing times by season.",
        "Summer sailings to Skerra",
        ["Boats leave Port Ansel at 07:10, 08:30, 09:50, 11:10, 12:30, 14:20, 15:40, 17:00 and 18:45."],
    ),
    "/timetables/summer/holm/": (
        "Timetable | Saltmarsh Ferries",
        "Sailing times by season.",
        "Summer sailings to Holm",
        [
            "Boats leave Port Ansel at 08:00, 09:30, 11:00, 12:30, 14:00, 16:00 and 18:00. On Saturdays a 20:15 boat runs back from the pub."
        ],
    ),
    "/timetables/summer/little-tarn/": (
        "Timetable | Saltmarsh Ferries",
        "Sailing times by season.",
        "Summer sailings to Little Tarn",
        ["Hourly from 10:00 until 17:00. The last boat back leaves the slipway at 17:30."],
    ),
    "/timetables/summer/vessay/": (
        "Timetable | Saltmarsh Ferries",
        "Sailing times by season.",
        "Summer sailings to Vessay",
        ["Tuesdays and Fridays at 08:15 from Skerra. Connect from Port Ansel on the 07:10."],
    ),
    "/timetables/winter/": (
        "Timetable | Saltmarsh Ferries",
        "Sailing times by season.",
        "Winter timetable",
        [
            "Runs from October to the week before Easter. Three boats a day to Skerra, two to Holm, weekends only to Little Tarn.",
            "Sailings are more likely to change in winter. Check the weather page on the morning you travel.",
        ],
    ),
    "/timetables/easter/": (
        "Timetable | Saltmarsh Ferries",
        "Sailing times by season.",
        "Easter timetable",
        ["Extra boats from Good Friday to Easter Monday. All islands except Gull Rock."],
    ),
    "/tickets/": (
        "Tickets: how they work and where to buy them",
        "Buy Saltmarsh Ferries tickets online, at the pier or on board. What each ticket covers and how long it lasts.",
        "Tickets",
        [
            "Buy online, at the pier office or on board with a card. The price is the same in all three places.",
            "See [fares](/tickets/fares/), [island passes](/tickets/island-pass/), [taking a car](/tickets/vehicles/), [bikes on board](/tickets/bikes/) and [refunds](/tickets/refunds/).",
        ],
    ),
    "/tickets/fares/": (
        "Ferry fares for every island and age",
        "Single and return fares to all five islands for adults, children and over-65s, with what under-fives pay.",
        "Fares",
        [
            "Under-fives travel free. Children from five to fifteen pay half.",
            "An [Island Pass](/tickets/island-pass/) is cheaper than three separate returns.",
            "Islanders travel at the resident rate. Bring proof of address the first time.",
        ],
    ),
    "/tickets/island-pass/": (
        "Island Pass: five days of unlimited crossings",
        "The Island Pass covers every scheduled crossing for five days in a row. Who it suits and what it leaves out.",
        "Island Pass",
        [
            "Five days in a row, any scheduled boat, as many times as you like.",
            "It leaves out landing trips to Gull Rock and the night boat, which have their own tickets.",
        ],
    ),
    "/tickets/vehicles/": (
        "Taking a car or van to Skerra",
        "Only Skerra takes vehicles. How to book deck space, the height limit and when to arrive at the pier.",
        "Taking a vehicle",
        [
            "Skerra is the only island that takes cars. The deck has a height limit of 2.6 metres.",
            "Book at least two days ahead in July and August. Arrive thirty minutes before the boat leaves.",
        ],
    ),
    "/tickets/bikes/": (
        "Bikes on board: spaces, tandems and trailers",
        "Bikes travel free on every Saltmarsh route. How many each boat takes and what to do with tandems and trailers.",
        "Bikes on board",
        [
            "Bikes go free on every route. The Marram takes thirty and the Samphire takes twelve.",
            "Tandems count as two. Phone ahead with a trailer.",
        ],
    ),
    "/tickets/refunds/": (
        "Refunds and cancelled sailings",
        "What you get back when we cancel, when you cancel, and how long the money takes to arrive.",
        "Refunds",
        [
            "If we cancel, you choose a full refund or another sailing. If you cancel the day before, you lose nothing.",
            "Refunds reach your card within five working days.",
        ],
    ),
    "/journal/": (
        "Journal: notes from the boats and the islands",
        "Stories, seasonal notes and practical advice from the crew and the people who live on the islands.",
        "Journal",
        [
            "[A weekend on Skerra without a car](/journal/skerra-without-a-car/)",
            "[What the skipper looks at before sailing](/journal/before-sailing/)",
            "[Packing for a day that changes its mind](/journal/packing/)",
            "[Older entries](/journal/page/2/)",
        ],
    ),
    "/journal/page/2/": (
        "Journal, page 2",
        "Older stories and seasonal notes from the crew and the people who live on the islands, continued from page one.",
        "Journal, page 2",
        [
            "[Counting puffins on Vessay](/journal/counting-puffins/)",
            "[The last keeper of Holm](/journal/last-keeper/)",
            "[Older entries](/journal/page/3/)",
        ],
    ),
    "/journal/page/3/": (
        "Journal, page 3",
        "The oldest stories and seasonal notes from the crew and the people who live on the islands, continued.",
        "Journal, page 3",
        [
            "[Winter on the Samphire](/journal/winter-on-the-samphire/)",
            "[How to eat on an island with no shop](/journal/no-shop/)",
        ],
    ),
    "/journal/skerra-without-a-car/": (
        "A weekend on Skerra without a car",
        "",
        "A weekend on Skerra without a car",
        [
            "Take the first boat and you have the island to yourself until eleven.",
            "Everything you need to know about Skerra beaches is which way the wind is blowing, and the woman in the shop will tell you.",
            "We hired nothing and walked everywhere. There is room for bikes on board if you would rather ride.",
            "On Sunday we watched the rain from the guesthouse and caught the 15:40 home.",
        ],
    ),
    "/journal/before-sailing/": (
        "What the skipper looks at before sailing",
        "",
        "What the skipper looks at before sailing",
        [
            "Wind matters less than people think. It is the swell, and which way it meets the harbour mouth.",
            "We check three forecasts and then look out of the window. Gull Rock is the first trip we call off and the last we promise.",
            "If a boat is cancelled the office updates the weather and cancellations page before the phones start.",
        ],
    ),
    "/journal/packing/": (
        "Packing for a day that changes its mind",
        "",
        "Packing for a day that changes its mind",
        [
            "Bring a layer more than the forecast says and a bag that closes.",
            "There is nowhere to buy lunch on Vessay. On Holm the pub stops serving at eight.",
            "If you own walking poles, the walk up to Holm lighthouse is kinder with them.",
        ],
    ),
    "/journal/counting-puffins/": (
        "Counting puffins on Vessay",
        "",
        "Counting puffins on Vessay",
        [
            "You count burrows, not birds. Then you put your arm in one in four of them.",
            "This year the Vessay bird reserve had more occupied burrows than in any spring the warden can remember.",
            "Visitors can help for a morning in June. The bothy fills first, so write early.",
        ],
    ),
    "/journal/last-keeper/": (
        "The last keeper of Holm",
        "",
        "The last keeper of Holm",
        [
            "Ewan Sorley left the light on a Tuesday, and the lamp has looked after itself since.",
            "He still climbs the stairs of Holm lighthouse most weeks, to check on it, he says, as you would a neighbour.",
            "His logbooks are on the ground floor. Ask to see the entry for the regatta.",
        ],
    ),
    "/journal/winter-on-the-samphire/": (
        "Winter on the Samphire",
        "",
        "Winter on the Samphire",
        [
            "From November the crew is three and the passengers are mostly post.",
            "The winter timetable leaves long gaps in the afternoon, which is when the painting gets done.",
            "Some days nobody crosses at all. We go anyway.",
        ],
    ),
    "/journal/no-shop/": (
        "How to eat on an island with no shop",
        "",
        "How to eat on an island with no shop",
        [
            "Plan for one more meal than you think. Boats are late and walks are longer than they look.",
            "The bothy has a stove and two pans. It does not have salt.",
            "With an Island Pass you can always cross back to Holm for dinner.",
        ],
    ),
    "/help/": (
        "Help with your journey",
        "Answers about dogs, luggage, weather, accessibility and lost property, and how to reach the harbour office.",
        "Help",
        [
            "Most questions we get are about [dogs](/help/dogs/), [luggage](/help/luggage/) and [the weather](/help/weather/).",
            "We also have pages on [accessibility](/help/accessibility/), [lost property](/help/lost-property/) and [taking pets](/help/pets/).",
            "Still stuck? [Contact the harbour office](/help/contact/).",
        ],
    ),
    "/help/accessibility/": (
        "Accessibility on our boats and piers",
        "Step-free boarding, toilets, seating and assistance on each Saltmarsh boat, and what to tell us before you travel.",
        "Accessibility",
        [
            "The Marram has a lift, an accessible toilet and level boarding at Port Ansel and Skerra.",
            "The Samphire is step-free except at very low water, when the ramp is steep. Call us and we will tell you the tide.",
        ],
    ),
    "/help/dogs/": (
        "Taking a dog on the ferry",
        "Dogs travel free on leads. Where they can sit on each boat and which islands restrict them in spring.",
        "Dogs",
        [
            "Dogs travel free and stay on a lead. They are welcome on the open deck and in the rear cabin.",
            "Vessay does not allow dogs between April and August because of ground-nesting birds.",
        ],
    ),
    "/help/luggage/": (
        "Luggage: what you can bring on board",
        "How much luggage you can bring, where it goes and how to send a trunk or a week of shopping to an island.",
        "Luggage",
        [
            "Bring what you can carry in one trip from the pier. Large bags go in the racks by the door, and the crew will help with anything heavy if you ask.",
            "Kayaks, surfboards and trunks travel as freight on the morning boat. Label everything with your name, the island and a phone number, and hand it in at the pier office an hour before sailing.",
            "We cannot carry petrol, gas bottles or fireworks on any passenger sailing, whatever the size.",
        ],
    ),
    "/help/baggage/": (
        "Baggage allowance",
        "Baggage rules for Saltmarsh Ferries passengers, including large items, freight and things we cannot carry.",
        "Baggage allowance",
        [
            "Bring what you can carry in one trip from the pier. Large bags go in the racks by the door, and the crew will help with anything heavy if you ask.",
            "Kayaks, surfboards and trunks travel as freight on the morning boat. Label everything with your name, the island and a phone number, and hand it in at the pier office an hour before sailing.",
            "We cannot carry petrol, gas bottles or fireworks on any passenger sailing, whatever the size.",
        ],
    ),
    "/help/weather/": (
        "Weather and cancellations",
        "How we decide whether to sail, where we post cancellations and what to do if you are stuck on an island.",
        "Weather and cancellations",
        [
            "We decide by 06:30 for morning boats and by noon for the afternoon. Changes go on this page first.",
            "If you are stranded we will find you a bed. It has happened four times in nine years.",
            "Cancelled sailings are refunded. See [refunds](/tickets/refunds/).",
        ],
    ),
    "/help/lost-property/": (
        "Lost property",
        "Left something on a boat or at the pier? How long we keep it and how to get it back.",
        "Lost property",
        ["We keep things for three months in a cupboard at the pier office. Most of it is single gloves."],
    ),
    "/help/contact/": (
        "Contact the harbour office",
        "Phone, email and opening hours for the Saltmarsh Ferries harbour office at Port Ansel.",
        "Contact",
        [
            "The office is open from 06:30 until the last boat is in. Phones are quietest after two. See also [baggage](/help/baggage/)."
        ],
    ),
    "/offers/winter-walkers/": (
        "Winter walkers: two crossings for one",
        "Between November and February, two people cross to Skerra or Holm for the price of one on weekdays.",
        "Winter walkers",
        ["Two people, one fare, any weekday from November to February. Show this page at the pier."],
    ),
    "/offers/school-trips/": (
        "School trips to Little Tarn and Holm",
        "Group rates, a teaching pack and a crew talk for schools visiting Little Tarn and Holm in term time.",
        "School trips",
        [
            "Groups of ten or more pupils travel at a flat rate in term time. The crew will talk about knots for as long as you let them."
        ],
    ),
}

NOINDEX = {"/islands/vessay/", "/routes/night-boat/"}
NO_CANONICAL_SECTIONS = ("/journal/",)
REDIRECTS = {"/fares/": "/tickets/fares/"}
NOT_IN_SITEMAP = {"/help/baggage/", "/journal/page/2/", "/journal/page/3/"}
MISSING_ALT = {"/islands/skerra/", "/islands/gull-rock/", "/journal/packing/"}

ROBOTS = f"""User-agent: *
Disallow: /account/

User-agent: GPTBot
Disallow: /journal/

User-agent: CCBot
Disallow: /

Sitemap: {ORIGIN}/sitemap.xml
"""


def _inline(text: str) -> str:
    import re

    return re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r'<a href="\2">\1</a>', text)


def render(path: str, page: Page, *, earlier: bool) -> str:
    title, description, h1, paragraphs = page
    if title and path.startswith("/journal/"):
        title = f"{title} | {BRAND}"
    noindex = path in NOINDEX or (earlier and path.startswith("/routes/port-ansel-"))
    if earlier and path == "/islands/vessay/":
        noindex = False
    head = [
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f"<title>{title}</title>",
    ]
    if description and not (earlier and path.startswith("/tickets/")):
        head.append(f'<meta name="description" content="{description}">')
    if noindex:
        head.append('<meta name="robots" content="noindex">')
    if not path.startswith(NO_CANONICAL_SECTIONS):
        head.append(f'<link rel="canonical" href="{ORIGIN}{path}">')
    for name, value in (("title", h1), ("description", description or h1), ("url", f"{ORIGIN}{path}")):
        head.append(f'<meta property="og:{name}" content="{value}">')
    head.append(f'<meta property="og:image" content="{ORIGIN}/share.jpg">')
    for name, value in (("card", "summary_large_image"), ("title", h1), ("description", description or h1)):
        head.append(f'<meta name="twitter:{name}" content="{value}">')
    head.append(f'<meta name="twitter:image" content="{ORIGIN}/share.jpg">')
    nav = "".join(f'<a href="{href}">{label}</a>' for href, label in NAV)
    foot = "".join(f'<a href="{href}">{label}</a>' for href, label in FOOTER)
    if earlier and path == "/help/":
        paragraphs = [*paragraphs, "Planning ahead? See the [2019 timetable](/timetables/2019/)."]
    body = "".join(f"<p>{_inline(text)}</p>" for text in paragraphs)
    alt = "" if path in MISSING_ALT else f' alt="{h1}"'
    image = f'<img src="/photos{path.rstrip("/") or "/harbour"}.jpg"{alt}>'
    heading = f"<h2>{h1}</h2>" if earlier and path.startswith("/islands/holm") else f"<h1>{h1}</h1>"
    return (
        f'<!doctype html><html lang="en"><head>{"".join(head)}</head><body><header><nav><a href="/">{BRAND}</a>{nav}</nav>'
        f"</header><main>{heading}{image}{body}</main><footer>{foot}</footer></body></html>"
    )


class ExampleFetcher:
    """Serve the fictional site from memory. It never opens a connection."""

    def __init__(self, *, earlier: bool) -> None:
        self.earlier = earlier
        self.pages = {
            path: page
            for path, page in PAGES.items()
            if not (earlier and path in {"/routes/night-boat/", "/help/baggage/"})
        }

    def _result(self, url: str, final: str, body: str, content_type: str) -> FetchResult:
        size = len(body.encode("utf-8"))
        return FetchResult(
            requested_url=url,
            final_url=final,
            status_code=200,
            content_type=content_type,
            content_length=size,
            bytes_read=size,
            elapsed_time=0,
            redirect_chain=(final,) if final != url else (),
            redirect_count=int(final != url),
            body=body,
        )

    async def fetch_url(self, url: str, request_id: str | None = None) -> FetchResult:
        del request_id
        path = urlsplit(url).path
        target = REDIRECTS.get(path, path)
        page = self.pages.get(target)
        if page is None:
            return FetchResult(requested_url=url, final_url=url, status_code=404, error=FetchErrorCode.HTTP_ERROR)
        return self._result(url, f"{ORIGIN}{target}", render(target, page, earlier=self.earlier), "text/html")

    async def fetch_control_file(self, url: str, request_id: str | None = None) -> FetchResult:
        del request_id
        if url.endswith("/robots.txt"):
            return self._result(url, url, ROBOTS, "text/plain")
        entries = "".join(f"<url><loc>{ORIGIN}{path}</loc></url>" for path in self.pages if path not in NOT_IN_SITEMAP)
        return self._result(url, url, f"<urlset>{entries}</urlset>", "application/xml")


async def record(*, earlier: bool) -> list[dict[str, object]]:
    # One worker keeps the recorded order identical on every run.
    crawler = SiteCrawler(ExampleFetcher(earlier=earlier), Settings(), max_pages=80, concurrency=1)
    return [event.model_dump(mode="json") async for event in crawler.crawl(f"{ORIGIN}/")]


async def build() -> dict[str, object]:
    return {
        "notice": "Saltmarsh Ferries is fictional. These events were recorded by crawling an invented site with the real engine.",
        "crawls": [
            {"id": "example-earlier", "at": "2026-11-14T09:20:00Z", "events": await record(earlier=True)},
            {"id": "example", "at": "2026-12-08T08:05:00Z", "events": await record(earlier=False)},
        ],
    }


def main() -> None:
    OUTPUT.write_text(json.dumps(asyncio.run(build()), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {OUTPUT.relative_to(ROOT).as_posix()}")


if __name__ == "__main__":
    main()
