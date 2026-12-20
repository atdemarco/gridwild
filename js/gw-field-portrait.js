// Original pixel sprites. The portrait and its 40px map crop share the same
// coordinates. Each letter is one pixel, dots are transparent, # is the ink.
/* global module */
(function () {
  const cache = new Map();
  const coats = {
    fern: ["194338", "277451", "48ac68", "ace47e"],
    moss: ["394126", "687832", "94af45", "daec77"],
    amber: ["763521", "bd582a", "ef922f", "ffda6c"],
    lichen: ["44504e", "798d77", "b0c29a", "eef4ba"],
    night: ["262456", "494692", "7578d8", "b8c7ff"],
    river: ["163b54", "176484", "26a8bd", "82eff0"]
  };
  // Heads are mirrored about the center seam. The cap band sits at y=21.
  const animals = {
    naturalist: {
      name: "Fox",
      fur: ["993826", "ea682a", "ffae43"],
      head: `
        ..###...........
        ..#d##..........
        ..#dd##.........
        ..#daaa##.......
        ..#daHAA#.....##
        ..#daHAAA#####HH
        ..#daWwAAAHHHHHA
        ..#aWppwAAAHHAAA
        ..#aWpppwAAAAAAA
        ..#aWppaAAAAAAAA
        ...#aaAAAAAAAHAA
        ...#aAAAAHHAAAAA
        ..#aAAAAHHHAAAAA
        ..#aAAAAAAAAAAAA
        .#aAAAAA###AAAAA
        .#aAAAA#W###AAAA
        #aawAAA#####AAAW
        #awWWAA#####AAWW
        .#wWWWW#dd#AAWWW
        #wWpppWW##WWWW##
        #cWWWWWWWWWWW###
        .##wWWWWWWWWWWw#
        ...#cwWWWWWWWw#W
        ....##cwWWWWWWWW
        ......##ccwwwwww
        ........########`
    },
    bug_hunter: {
      name: "Tree frog",
      fur: ["247255", "70bb3d", "b6ed5a"],
      head: `
        ................
        ................
        ................
        ................
        .....#####......
        ...##HHHHH##....
        ..#HHAAAAAA#....
        ..#HAAAAAAAA####
        .#HAAAHHAAAAAHHH
        .#HAAHAAHAAAAAAA
        .#AAAHHHHAAAAAAA
        .#AAA#####AAAAAA
        .#AA#######AAAAA
        .#AA#WW####AAAAA
        .#AA#WW####AAAAA
        .#AA#######AAA#A
        #aAAA#ddd#AAAAAA
        #aAppp###AAAAAAA
        #aApppAA#AAAAAAA
        #aAAAAAAA#######
        .#aaAAAHHHHWWWWW
        .#waHHHWWWWWWWWW
        ..#cwWWWWWWWWWWW
        ....##cwWWWWWWWW
        ......###cccwwww
        .........#######`
    },
    birder: {
      name: "Chickadee",
      fur: ["202034", "303447", "565574"],
      head: `
        ................
        ................
        ...........##...
        ...........#H##.
        ..........##HHH#
        ........##HHHHHH
        ......##HHAAAAAA
        .....#HHAAAAAAAA
        ....#HHAAAAAAAAA
        ...#HAAAAAAAAAAA
        ...#AAAAAaaaAAAA
        ..#AAAAaaaaaaAAA
        ..#AAaaaaHHHaaaa
        ..#AaaaHH###Haaa
        .#Aaawwa#W###aaa
        .#awWWWW#####aaa
        .#wWWWWW#dd##aa#
        .#WWWWWWW###aa#H
        .#WWWWWWWWWWw#AA
        .#wWpppWWWWWwW##
        ..#wWWWWWWWwaaaa
        ..#cwWWWWWwaaaaa
        ...#ccwWWWwaaaaa
        .....##ccwwwaaaa
        .......###cccwaa
        ..........######`
    },
    fungus_friend: {
      name: "Field mouse",
      fur: ["885043", "ca8356", "f5bc7b"],
      head: `
        .....####.......
        ...##HHHH##.....
        ..#HHAAAAAA#....
        .#HAApppppAA#...
        #HAApPPPPppAA#..
        #HAppPPPPPppA###
        #HApPPPPPppaAHHH
        #AApPPPPpaAHHHAA
        #aAppPPpaAHHAAAA
        .#AappaaAHAAAAAA
        .#aaaaaAAAAAHAAA
        ..###aAAAAHHAAAA
        ....#AAAAHHAAAAA
        ...#aAAAAAAAAAAA
        ...#AAAAA###AAAA
        ..#aAAAA#W###AAA
        ..#aAAAA#####AAW
        .#aAAwAA#####AWW
        .#aAwwWW#dd#WWWW
        .#awpppWW##WWWPP
        #wwWWWWWWWWWWWW#
        ..#cWWWWWWWWWWw#
        .#.#cwWWWWWWWw#W
        .....##wwWWWWWWW
        .......##ccwwwww
        .........#######`
    },
    urban_ranger: {
      name: "Raccoon",
      fur: ["434256", "838591", "c2c4bd"],
      head: `
        ................
        ................
        ....###.........
        ...#HHH##.......
        ..#HAAAAA##.....
        ..#AAAAaaa##.###
        ..#AadddaAA##HHH
        ..#AadddaAHHHAAA
        ..#AaaaaAHHAAAAA
        ..#aAAAaAAAAAaaA
        ...#AAAAAAaaaaaA
        ...#AAAHHHHaaaaA
        ..#AAHHWWWWWHaaA
        ..#AHWWaaaaWWWHH
        .#AWWaaa###aaWWA
        .#Waaaad#W###aaW
        #Aaaaddd#####aaa
        #aaadddd#####aaa
        .#aaddda#dd#aaww
        #HWWaaaaa##awW##
        #cWWWWwaawwWW###
        .##wwWWWWWWWWWW#
        ...#ccwwWWWWWW#W
        ....##ccwWWWWWWW
        ......##ccwwwwww
        ........########`
    },
    night_moth_seeker: {
      name: "Bat",
      fur: ["40315e", "79609f", "b49bda"],
      head: `
        .##.............
        .#H##...........
        .#HHH##.........
        .#aAAAH#........
        .#aAapAH#.......
        .#aAPppAH#...###
        .#aAPpppA####HHH
        .#aAPPppaAHHHAAA
        ..#aAPPpaAHAAAAA
        ..#aAPPaaAAAAAAA
        ...#aAAaAAAAAHAA
        ...##aAAAAHHHAAA
        ...#AAAAHHHAAAAA
        ...#AAAaHHHaaaaA
        ..#AAAaa###aaaaa
        ..#aAaa#W###aaaa
        .#aAaaa#####aaaa
        .#aAAAA#####aaaH
        .#aAAHH#dd#aaHHH
        .#aHppHH##HHHHPP
        ..#aHHHHHHHHHHH#
        ...#aAHHHHHH####
        ....#aaAAHHHWWaa
        .....##aaAHHWAAA
        .......##aaaaaaa
        .........#######`
    }
  };

  // Small enamel patch on the satchel, independent of the hat.
  const patches = {
    "🌿": "..g...g ..gg.gg ...ggg. gg.g... .ggg.gg ...ggg. ...g...",
    "🪲": "..#.#.. ...#... .gg#gg. #gG#gG# .gg#gg. #gg#gg# ..ggg..",
    "🐦": ".rrr... .r#r... Yrrr... .wrrrrr .wrrr.. ..wwrr. ..B.B..",
    "🍄": "..RRR.. .RWRWR. RRWRRRR RRRWRRR ..ccc.. ..WWW.. ..ccc..",
    "🏙️": "...r... ...r.rr rr.rrWr rW.rrrr rrrrWrr rWrrrrr rrrrrrr",
    "🌙": "..rr... .rr.... rr...r. rr..... rr....r .rr..rr ..rrrr.",
    "🦋": "v.....v vv...vv vVv#vVv .vv#vv. ..v#v.. .vV#Vv. .vv.vv.",
    "🐝": "..W.W.. .WW.WW. ..###.. #Y#YY#. #Y#YY## .Y#YY#. ..###..",
    "🦊": "R.....R RR...RR RRRRRRR R#RRR#R wWRRRWw .WW#WW. ...w...",
    "🧭": "..rrr.. .rWWRR. rWWRRWr rWrRWWr rrrWWWr .rrWWr. ..rrr.."
  };

  // The 3D model shares the portrait art without creating a canvas.
  function characterArt(type, color, icon) {
    const archetype = Object.hasOwn(animals, type) ? type : "naturalist";
    const animal = animals[archetype];
    const [a, A, H] = animal.fur;
    const [D, T, t, L] = Object.hasOwn(coats, color) ? coats[color] : coats.fern;
    const colors = {
      a,
      A,
      H,
      D,
      T,
      t,
      L,
      "#": "201923",
      d: "332536",
      B: "673938",
      b: "ac5b37",
      i: "eb9850",
      c: "d1946d",
      w: "ffda9c",
      W: "fff5cf",
      p: "ffa08c",
      P: "d85a69",
      R: "eb552c",
      Y: "ffca45",
      y: "f69b24",
      G: "b9e965",
      g: "458343",
      r: "3881a1",
      C: "77eff0",
      v: "9650ac",
      V: "e7a4fe",
      s: "8b91ae"
    };
    const patch = Object.hasOwn(patches, icon) ? patches[icon] : patches["🧭"];
    return { archetype, animal, colors, patch };
  }

  function paint(state, art, small) {
    const { animal, colors, patch } = art;
    const gear = state.equipped || {};
    const canvas = document.createElement("canvas");
    canvas.width = small ? 40 : 96;
    canvas.height = small ? 40 : 80;
    const ctx = canvas.getContext("2d");
    if (small) ctx.translate(-28, -6);
    function box(x, y, width, height, color) {
      ctx.fillStyle = "#" + (colors[color] || color);
      ctx.fillRect(x, y, width, height);
    }
    function sprite(x, y, rows, mirror = false) {
      for (const row of rows.trim().split(/\s+/)) {
        for (let i = 0; i < row.length; i++) {
          if (row[i] === ".") continue;
          box(x + i, y, 1, 1, row[i]);
          if (mirror) box(95 - x - i, y, 1, 1, row[i]);
        }
        y++;
      }
    }
    function oval(cx, cy, rx, ry, color) {
      for (let j = -ry; j <= ry; j++) {
        const dx = Math.round(rx * Math.sqrt(1 - (j / (ry + 0.25)) ** 2));
        box(cx - dx, cy + j, dx * 2 + 1, 1, color);
      }
    }

    const night = animal === animals.night_moth_seeker;
    const city = animal === animals.urban_ranger;
    function landscape() {
      // Fixed placement keeps the scenery stable whenever equipment changes.
      let seed = 175;
      const random = (n) => (seed = (seed * 16807) % 2147483647) % n;
      const sky = night
        ? ["1c1d45", "2d2b64", "533b83", "905180", "f08682"]
        : city
          ? ["553e79", "945b88", "e5827c", "ffa975", "ffe791"]
          : ["4495ae", "61bac0", "90d9bc", "ffe096", "ffb875"];
      sky.forEach((color, i) => box(0, [0, 9, 17, 23, 29][i], 96, 14, color));
      oval(71, 17, 10, 10, night ? "7165a6" : "ffdf85");
      oval(71, 17, 8, 8, "W");
      if (night) oval(74, 14, 7, 7, sky[1]);
      for (let i = 0; i < 22; i++) {
        const x = random(96),
          y = random(20) + 5;
        if (night) box(x, y, 1, 1, "W");
        else {
          box(x - 4, y, random(11) + 5, 1, "ffe6ae");
          box(x, y - 1, random(6) + 1, 1, "fff4d0");
        }
      }
      // Distant ridges, or a sunlit urban skyline.
      for (let x = 0; x < 96; x++) {
        const top = 28 + Math.round(4 * Math.cos(x / 5) + 2 * Math.sin(x / 3)) + random(2);
        box(x, top, 1, 20, night ? "513665" : city ? "af6178" : "72a392");
        box(x, top, 1, 1, night ? "bd709a" : city ? "edac80" : "c1d79b");
      }
      if (city)
        for (let x = 0; x < 96; x += 6) {
          const y = 18 + random(14);
          box(x, y, 6, 26, "714d72");
          box(x, y, 1, 21, "e68e73");
          for (let i = y + 2; i < 40; i += 3) box(x + 2 + random(2), i, 2, 1, "ffd595");
        }
      function pine(x, y, h, color) {
        box(x, y, 1, h, color);
        for (let j = 2; j < h - 1; j++) {
          const w = Math.floor(j * 0.23 + (j % 5) * 0.45);
          box(x - w, y + j, w * 2 + 1, 1, color);
        }
      }
      for (let i = 0; i < 33; i++) {
        const h = 7 + random(17);
        pine(random(96), 44 - h, h, night ? "332752" : city ? "503957" : "3f7770");
      }
      box(0, 43, 96, 17, night ? "50477f" : "66b8ae");
      for (let i = 0; i < 55; i++)
        box(random(96), 44 + random(12), random(6) + 1, 1, night ? "ab82c2" : "ffe6a4");
      [1, 91, 9, 86, -3, 99].forEach((x, i) => {
        const y = [-6, 3, 14, 20, 9, -5][i];
        pine(x, y, 55 - y, night ? "272044" : "23534c");
        pine(x + 1, y + 4, 52 - y, "192e38");
      });
      for (let i = 0; i < 24; i++) {
        const x = random(96);
        const y = 61 - Math.floor(Math.abs(x - 48) / 5) - random(4);
        oval(x, y, 6, 4, night ? "5e5480" : "749741");
        oval(x, y + 2, 6, 4, night ? "3b3859" : "375f3d");
      }
      box(0, 56, 96, 24, night ? "3b3859" : "375f3d");
      oval(48, 63, 43, 9, night ? "655581" : "88aa49");
      oval(48, 63, 34, 8, night ? "9b7084" : "dfab5d");
      for (let i = 0; i < 110; i++) {
        const x = random(96),
          y = 55 + random(20);
        box(x, y, 1 + random(3), 1, night ? "776386" : Math.abs(x - 48) < 29 ? "f7cd76" : "99bc55");
      }
      oval(48, 66, 20, 3, night ? "302644" : "75432f");
      for (let x = 0; x < 100; x += 3) {
        const y = 70 + random(5) - Math.max(0, Math.floor((Math.abs(x - 48) - 23) / 2));
        box(x - 2, y, 6, 80 - y, night ? "25213e" : "193637");
        sprite(x - 2, y - 4, night ? "v...V .vv.v v.vv. .vvv." : "g...G .Gg.g g.gg. .ggg.");
        if (random(4) === 0) sprite(x, y - 6, x % 2 ? ".W. WYW .W." : ".p. pYp .P.");
        sprite(x, y + random(6), night ? "..v. .v.. v..." : "..g. .g.. g...");
      }
    }

    function trail(id) {
      const mote = {
        firefly_trail: ".g. gYg .g.",
        falling_leaves: "..yR .yYR yRR. .b..",
        spore_drift: ".WW. WppW .cc. .w..",
        pollen_drift: ".Y. YWY .Y.",
        moth_dust: "V...V vVWVv .v.v."
      }[id];
      if (typeof mote !== "string") return;
      for (const [x, y] of [
        [11, 30],
        [19, 42],
        [28, 19],
        [17, 12],
        [71, 33],
        [81, 25],
        [84, 42],
        [62, 9]
      ]) {
        if (id === "firefly_trail") {
          ctx.globalAlpha = 0.38;
          oval(x + 1, y + 1, 4, 4, "Y");
          ctx.globalAlpha = 1;
        }
        sprite(x, y, mote);
        box(x + 4, y - 2, 1, 1, "W");
      }
    }

    function outfit() {
      // Silhouettes behind the backpack.
      if (animal === animals.naturalist || animal === animals.urban_ranger) {
        sprite(
          59,
          43,
          `
          .........### ........#WW# .......#WWW# ......#WWWW# .....#WWWww#
          ....#AwWwAA# ...#AAAwAAA# ..#HAAAAAAa# .#HAAAAAAaa# .#HAAAAAaa#.
          #HAAAAAaaa#. #AAAAAaaa#.. #AAAAaaa#... #AAaaaa#.... #aaaa##..... #####.......
        `
        );
        if (city) sprite(63, 48, ".aaaa... ..aaaaa. ....aaa. aa...... .aaa.... ..aaaa.. ....aa..");
      }
      if (night)
        sprite(
          26,
          38,
          `
        ......### ..####vV# .#vvvVVV# #vvvVVVv# #vvVv#vv# #vVv##vv#
        #vv#v#vv# #vv#v#vv# #v#vv#vv# ##..v#vv# #....#vv#
      `,
          true
        );
      const cape = gear.hat?.id === "spring_ephemeral_cape";
      if (cape)
        sprite(
          29,
          37,
          `
        ........### .......#ppp ......#pppP .....#pppPP ....#ppppPP ....#pppPPv
        ...#pppPPvP ...#pppPPvP ..#pppPPvPP ..#pppPPvPP ..#pppPPvPP .#pppPPvPPv
        .#pppPPvPPv .#pppPPvPPv #WWppPPvPPv #ppWWPvPPvv .##ppWWWWWW ...########
      `,
          true
        );
      // Laced boots, trousers, sleeves, straps and scarf.
      sprite(
        33,
        53,
        `
        ....########### ...#ddddddddddd ...#ssssssddddd ...#ddddddddddd
        ...#ddddddd###. ...#########... ...#iibbbbb#... ...#bBBwwwB#...
        ..##bBBbbbB#... .#ibbBBwwwB#... #ibbBBBBBBB#... #bbbbbbBBBB#...
        #dddddddddd#... ############...
      `,
        true
      );
      sprite(
        31,
        35,
        `
        ....############# ...#bbbiBBBBBBBBB ..#bi##TTTTTTTTTT ..#b#ttLLLLLLLLLL
        .#b#LtbtTTTTTTTTT .##LttbBtLLLLLLLL .#LtttbBttttttttt #LttTTbBttttttttt
        #LttTTbBLtttttttt #tttDTbBttttttttt #ttTD#bBTtttttttt #ttTD#bbBTttttttt
        #TTTD#TbbBTtttttt #DDD##TTbbBTttttt #wwc#DTTTbbBTtttt #wcc#DTTTTbbBTttt
        .###.#TttttbbBTtt .....#TtttttbbBTt .....#TttttttbbBT .....#TTTTTTTTbbB
        .....#DDDDDDDDDDD .....############
      `,
        true
      );
      box(47, 42, 2, 13, "D");
      for (const y of [44, 48, 52]) box(47, y, 1, 1, "Y");
      sprite(
        37,
        36,
        `
        #RRRRRRRRRR #yyyyyyyyyy .#RRRRRRRRR ..##BBBRRRR ....###BBBB .......####
      `,
        true
      );
      sprite(38, 39, "..#### .#yRR# .#yRR# #yRRB# #yRRB# #BBB#. .###..");
      if (cape) sprite(34, 37, "..pp.... .pWWp.pp pWWWWpWW pWWYWWWW .pWWWppW ..ppp.Pp");
      // The satchel is the mount for the player's selected icon.
      sprite(
        50,
        46,
        `
        .###########. #biiiiiiiiib# #iwwwwwwwwwb# #bwwwwwwwwwb# #bwwwwwwwwwb#
        #bwwwwwwwwwb# #bwwwwwwwwwb# #bwwwwwwwwwb# #bwwwwwwwwwb# #bwwwwwwwwwb#
        #bwwwwwwwwwb# #BBBBBBBBBBB# .###########.
      `
      );
      sprite(53, 49, patch);
      const title = {
        trail_scout_title: "..b.. .bb.. .bbi. .bbbB",
        fly_lord_title: "W.#.W W###W ..d.. .#.#.",
        fern_master_title: "g.g.g .ggg. ggGgg ..g..",
        night_explorer_title: ".YY.. YY... YY..Y .YYY.",
        the_lichened_one_title: "..g.. .gss. ssssg .ddd."
      }[gear.title?.id];
      if (typeof title === "string") {
        sprite(39, 47, "..R.R.. .RR.RR. .#####. #YYYYY# #YwwwY# #YwwwY# #YYYYY# .#####.");
        sprite(40, 50, title);
      }
    }

    function face() {
      sprite(32, 13, animal.head, true);
      if (animal === animals.birder) sprite(45, 29, "..##.. .#YY#. #yyyy# .#BB#. ..##..");
      switch (gear.hat?.id) {
        case "explorer_cap":
          sprite(
            34,
            10,
            `
            ............#### ...........#LLLL ........####TTTT ......##LLLLLttt
            .....#LLtttttTtt ....#LttttttTttt ...#LtttttttTttt ...#ttttttttTttt
            ..#ttttttttTtttt ..#TTTTTTTTTTTTT .###############
          `,
            true
          );
          sprite(32, 20, "..############# .#tttttLLLLLLLL #TTTTTTTTTTTTTT .##############", true);
          sprite(45, 14, "..YY.. .YWWY. YWWWWY .YWWY. ..YY..");
          break;
        case "rain_hat":
          sprite(
            30,
            10,
            `
            ............###### ..........##WWWWWW ........##WYYYYYYY .......#WYYYYYYYYY
            ......#WYYYYYYYYYY ......#YYYYYYYYYYY .....#YYYYYYYYYYYY .....#yyyyyyyyyyyy
            ....#BBBBBBBBBBBBB ...#iiiiiiiiiiiiii ..#WYYYYYYYYYYYYYY .#WYYYYYYYYYYYYYYY
            #yyyyyyyyyyyyyyyyy ##################
          `,
            true
          );
          break;
        case "professor_hat":
          sprite(
            30,
            8,
            `
            ................## .............###ss .........####ssddd ......###ssddddddd
            ..####ssdddddddddd ##ssdddddddddddddd .###dddddddddddddd ....####dddddddddd
            .......############ .......#ddddddd### .......#dddddddddd .......#ssssssssss
            .......###########
          `,
            true
          );
          sprite(60, 14, "YYYYY ....Y ....Y ....Y ....Y ....Y ....Y ...YYY ...yyy ...y.y ...y.y");
          break;
        case "fern_crown":
          sprite(
            31,
            10,
            `
            ................. ....g...........g ....gG.....g...gG .....gG....Gg..GG
            ..g..gGg...GGg.Gg ..gGg.Gg.g.GGggG. ...gGGgg.gG.gGgG. .g...ggGg.GGggGgG
            .gGGg..ggggggGGgg ..ggGGGGggGGGGggg ...gggggGGGGggggB .....BBBBBBBBByyY
          `,
            true
          );
          sprite(46, 18, ".WW. WYYW WyyW .WW.");
          break;
        case "moth_hood":
          sprite(
            30,
            7,
            `
            ...##............. ...#V#............ ....#V#....####### .....#V####VVVvvvv
            .....##VvVVvvvvvvv ....#vvvVvvvvvvvYY ...#vVVvvvvvvvvYYY ...#VVvvvvvvvvYYYv
            ..#VVvvvVvvvvvYYYv ..#VvvvVVvvvvvvYYY .#VvvvvVvvvvvvvvYY .#Vvvvvvvvvvvvaaaa
            .#Vvvvvaaaa####### #Vvvvaa####....... #Vvva##........... #vva#.............
            #vva#............. #va#.............. #va#.............. #va#..............
            #va#.............. #va#.............. #va#.............. #va#..............
            #va#.............. #vva#............. #Vva#............. .#Vva#............
            .#vvaa##.......... ..#vvaaa##........ ...#vvaaaa###..... ....#########.....
          `.replaceAll("a", "d"),
            true
          );
          sprite(44, 12, "vvvYYvvv vvYYvvvv vYYvvvvv vYYvvvvv vvYYvvYv vvvYYYvv");
          break;
      }
    }

    function tool() {
      const role = state.character?.archetype;
      if (role === "bug_hunter") {
        sprite(
          15,
          21,
          `
          ....####### ...#WWWWWWW## ..#W.W.W.W.WW# .#W.W.W.W.W.WW# #W.W.W.W.W.W.W#
          #WW.W.W.W.W.W.W# #W.W.W.W.W.W.WW# #WW.W.W.W.W.W.W# .#WW.W.W.W.W.WW#
          ..#WW.W.W.W.WW# ...#WW.W.W.WW# ....##WWWWWW# ......######
        `
        );
        for (let i = 0; i < 17; i++) sprite(26 + Math.floor(i / 2), 33 + i, "#iB#");
      } else if (role === "birder") {
        sprite(
          19,
          41,
          `
          ...####..#### ..#ssss##ssss# ..#dddd##dddd# .#sdddddddsddd# .#sddddYYdsddd#
          .############## #srrrrs##srrrrs# #rCWWrr##rCWWrr# #rWCrrd##rWCrrd# #rrrrrd##rrrrrd#
          #srrrds##srrrds# .######..######
        `
        );
      } else if (role === "fungus_friend") {
        sprite(26, 46, ".###### #Lttttt #ttttTT #TTTTD# .#####.");
        sprite(
          19,
          32,
          `
          ......##### ....##RRWWR## ...#pRRWWWRRR# ..#WRRRRWRRRWW# .#WWRRRRRRRRWWW#
          .#WRRRRWWWRRRWR# #RRRRRWWWWRRRRRR# #RWWRRRWWRRRRRWR# #RRRRRRRRRRRRRRR#
          .#BBBBBBBBBBBBB# ..###ccccc##### .....#www# .....#WWW# .....#WWW# ....#WWWWw#
          ....#WWWww# ....#WWwww# .....#####
        `
        );
      } else if (role === "urban_ranger") {
        sprite(
          19,
          38,
          `
          .....#....#....# ...##W####w####W# .##WgWwwwwWWWWWW# #WWggWwwwrWWgggW#
          #WWggWwwrrrWgggW# #WWWWrwrwwrWWgWW# #WWWrWrrwwWrWWWW# #WWrrWwwwwWWrRRW#
          #WrrWWwwwwWWWRRW# #WrWW####wwwWWWW# #WW##....####WWW# .##..........####
        `
        );
      } else if (role === "night_moth_seeker") {
        ctx.globalAlpha = 0.28;
        oval(24, 44, 13, 13, "y");
        ctx.globalAlpha = 1;
        sprite(
          18,
          33,
          `
          ....##### ...#Y...Y# ..#Y.....Y# ..#Y.....Y# ..#Y.....Y# .###########
          .#byyyyyyyb# #BBBBBBBBBBB# .#yWYYWYYWy# .#yWWWWWYWy# .#yWWWWWWWy# .#yWWWWWWWy#
          .#yWWWWWWWy# .#yYWWWWWYy# .#yYYYWYYYy# #BBBBBBBBBBB# .#byyyyyyyb# .###########
        `
        );
      } else {
        for (let i = 0; i < 13; i++) sprite(28 + Math.floor(i / 2), 40 + i, "#iB#");
        oval(25, 35, 8, 8, "#");
        oval(25, 35, 7, 7, "Y");
        oval(25, 35, 6, 6, "B");
        oval(25, 35, 5, 5, "r");
        oval(24, 34, 4, 4, "C");
        sprite(21, 31, "..WW .WW. WW.. W..W");
      }
      sprite(role === "fungus_friend" ? 26 : 30, 47, ".####. #HHAA# #AAAA# #aaa#. .###..");
    }

    function companion(id) {
      const pets = {
        fox_companion: [
          68,
          48,
          `
          .##.......## .#R#.....#R# .#wR#####Rw# .#wRRyyyRRw# .#RRRRRRRRR#
          #RR#RRRR#RRR# #ww#wwww#www# #wwww##wwwww# .##wwwwwww##...##
          ..#RRwwwRR#...#W# ..#RRwwwRR#..#WW# ..#RRwwwRR#.#wRR# ..#RRwwwRR##RRR#
          ..#BB#R#BB#RRR# ..############
        `
        ],
        luna_moth_companion: [
          67,
          22,
          `
          .##.....#...#.....## .#G##....#.#....##G# #GCGG##..#.#..##GGCG#
          #CGGGGG##.Y.##GGGGGC# #GGGYGGGG#Y#GGGGYGGG# .#GY#YGGG#Y#GGGY#YGG#
          ..#GYGGGG#Y#GGGGYGG# ...###ggg#y#ggg### ...#GGGGG#y#GGGGG# ...#GY#YG#.#GY#YG#
          ...#GGGG#...#GGGG# ...#G###.....###G# ..#G#...........#G# ..#g#...........#g# ..##.............##
        `
        ],
        salamander_companion: [
          65,
          54,
          `
          ...##...##......... ..#YW###YW#....###. .#d#ddddd#d#..#Ydd# #dYddYYdddY#...##d#
          #dddddddddd###.#d# .#YYYYYYYYYdYd#d# ..##ddddYddddYd# ..#Y#######Y### ..##......##
        `
        ],
        chickadee_companion: [
          69,
          35,
          `
          ....#####... ...#ssddd#.. ..#ddddddd#. .#dd#Wddddd# #y#d##WWWWd# .#WWWWWWWsd#
          ..#ddWWsssd#..## ..#wwWsdssd###d# ..#wwwWssd#ddd# ...#wwwddddd## ....########
          ......B..B.. .....BB.BB..
        `
        ],
        jumping_spider_companion: [
          69,
          52,
          `
          ....###### ...#ssssss# ..#d######d# .#d#W###W##d# #sW########Ws#
          .#dd##YY##dd# ###dppddppd### #.##dddddd##.# .#..######..#. .#..#....#..#.
        `
        ],
        october_moth_lantern: [
          69,
          34,
          `
          ......### .....#...# ....#.....# ....#.....# ...######### ..#RyyyyyyyR#
          .#RyyYYYYYyyR# .#RyWWYYYWWyR# .#RyYWWYWWYyR# .#RyYWWWWwYyR# .#RyYwYYYWYyR#
          .#RyyYYYYYyyR# ..#RyyyyyyyR# ...######### ......#Y# ......#R# .....#RRR# .....#####
        `
        ]
      };
      if (!Object.hasOwn(pets, id)) return;
      if (id === "october_moth_lantern") {
        ctx.globalAlpha = 0.26;
        oval(76, 43, 13, 13, "y");
        ctx.globalAlpha = 1;
      }
      sprite(...pets[id]);
    }

    function border(id) {
      const trim = {
        fern_border: "G",
        beetle_carapace_frame: "V",
        museum_label_frame: "w",
        brass_field_frame: "Y",
        winter_owl_pin: "C",
        summer_cicada_badge: "y"
      };
      if (!Object.hasOwn(trim, id)) return;
      const color = trim[id];
      for (const i of [1, 2]) {
        for (const y of [i, 79 - i]) box(i, y, 96 - 2 * i, 1, i === 1 ? "d" : color);
        for (const x of [i, 95 - i]) box(x, i, 1, 80 - 2 * i, i === 1 ? "d" : color);
      }
      const corner =
        {
          fern_border:
            "..g..G.g..G. .gGggGgGggGg gGGggggggggg .gggGGG.GG.. .Ggg.gG..G.. .ggG..g..... .GgG........ .gg......... ..gG........ .GgG........",
          beetle_carapace_frame:
            ".########## #VVVVvvvvr# #VCvVvvr##. #Vvvvr##... #VVvr#..... #vvr#...... #vv#....... #vr#....... #r#........ ##.........",
          museum_label_frame:
            "..wwwwwwww ..w....... wwwwwwwwww w.w....... w.w.w..... w.w....... w.w....... w.w.......",
          brass_field_frame:
            "..Y...... .yYYyyyy. YYYYYYYYY .YYBY.... .yYYy.... .yY...... .yY...... .yY......"
        }[id] || "..W.. ..W.. WWWWW ..W.. ..W..";
      sprite(1, 1, corner, true);
      sprite(1, 79 - corner.split(" ").length, corner.split(" ").reverse().join(" "), true);
      if (id === "winter_owl_pin")
        sprite(
          41,
          66,
          ".#.........#. .#W#######W#. #WWWWWWWWWWW# #WY#YWWWY#YW# .#WWWWYWWWW#. .#ssWWWWWss#. ..#sWsWsWs#.. ...#######..."
        );
      if (id === "summer_cicada_badge")
        sprite(
          41,
          66,
          "....#...#.... ...#GGGGG#... .##YgggggY##. #wW#GGYGG#Ww# #WWw#gyg#wWW# #wwww#Y#wwww# .####.Y.####."
        );
    }

    if (small) {
      oval(48, 26, 19, 19, "#");
      oval(48, 26, 18, 18, "w");
      oval(48, 26, 17, 17, "D");
      oval(48, 26, 15, 15, "t");
      sprite(
        37,
        36,
        "#tttttttttt .#TTTTTTTTT ..#LLLLLLLL ...#ttttttt ....#TTTTTT ......#DDDD ........###",
        true
      );
      face();
      if (gear.hat?.id === "spring_ephemeral_cape")
        sprite(34, 35, "..pWWp.. .pWWWWpp pWWYWWWW .pWWWWpp ..pWWp..", true);
    } else {
      landscape();
      trail(gear.trail?.id);
      outfit();
      face();
      tool();
      companion(gear.companion?.id);
      border(gear.frame?.id);
    }
    return canvas.toDataURL();
  }

  function render(state, small) {
    const type = state.character?.archetype;
    const animal = Object.hasOwn(animals, type) ? animals[type] : animals.naturalist;
    const gear = state.equipped || {};
    // Avoid canvas work on repeated presence polls. Only key by visible traits.
    const key = JSON.stringify([
      animal.name,
      state.color,
      gear.hat?.id,
      small
        ? null
        : [
            state.baseIcon || state.character?.icon,
            gear.title?.id,
            gear.frame?.id,
            gear.trail?.id,
            gear.companion?.id
          ]
    ]);
    if (!cache.has(key)) {
      const art = characterArt(type, state.color, state.baseIcon || state.character?.icon);
      const src = paint(state, art, small);
      if (cache.size >= 64) cache.delete(cache.keys().next().value);
      cache.set(key, src);
    }
    return { src: cache.get(key), name: animal.name };
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { characterArt };
  else window.GridWildFieldPortrait = { render, characterArt };
})();
