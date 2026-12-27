import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import sharp from "sharp";
import { breeds, findBreed, legacyBreed, profileBreed, speciesOptions } from "@/lib/pets/breeds";
import { breedIndex } from "@/lib/pets/breed-search";
import { InputError, parseProfile } from "@/lib/pets/input";
import { recommendations } from "@/lib/pets/model";

test("品种名、别名、插画和文件一一对应，没有以同一张图片充数", async () => {
  const files = new Set<string>();
  const hashes = new Set<string>();
  for (const item of breeds) {
    for (const name of [item.name, ...item.aliases]) assert.equal(findBreed(item.species, name), item, name);
    for (const path of [item.image, item.pose]) {
      if (!path) continue;
      assert.match(path, /^\/breeds\/[a-z]{1,2}\d+(?:-pose)?\.webp$/);
      const data = readFileSync("public" + path);
      const hash = createHash("sha256").update(data).digest("hex");
      assert.ok(!hashes.has(hash), path);
      hashes.add(hash);
      const meta = await sharp(data).metadata();
      assert.ok(meta.format === "webp" && meta.hasAlpha && meta.height >= 80 && meta.width >= 80, path);
      files.add(path.split("/").pop()!);
    }
  }
  assert.deepEqual(new Set(readdirSync("public/breeds").filter((f) => !f.startsWith("."))), files);
  assert.equal(breeds.filter((b) => /^d\d+$/.test(b.id)).length, 364);
  assert.equal(breeds.filter((b) => /^c\d+$/.test(b.id)).length, 81);
});

test("常见、全部和首字母目录按物种隔离，支持中文、别名、拼音、首字母和英文", () => {
  const dog = breedIndex("犬");
  const cat = breedIndex("猫");
  for (const species of speciesOptions) {
    const index = breedIndex(species);
    assert.equal(index.common.length, 12);
    const keys = index.sections.length ? index.sections : index.letters;
    const sorted = (items: typeof breeds) => items.map((b) => b.id).sort();
    assert.deepEqual(sorted(keys.flatMap((key) => index.browse(key))), sorted(index.browse()));
    assert.ok(index.browse().every((b) => b.species === species));
    assert.ok(index.letters.every((letter) => /^[A-Z]$/.test(letter)));
  }
  assert.equal(dog.browse().length + cat.browse().length, 624);
  assert.equal(speciesOptions.flatMap((species) => breedIndex(species).browse()).length, breeds.length);
  for (const word of ["金毛", "JĪN MÁO", "ｊｍｘｈｑ", "Golden Retriever"]) {
    assert.equal(dog.search(word)[0]?.name, "金毛寻回犬");
  }
  assert.equal(dog.search("泰迪")[0]?.name, "贵宾犬");
  assert.equal(dog.search("边牧")[0]?.name, "边境牧羊犬");
  assert.equal(dog.search("chongqing")[0]?.name, "重庆犬");
  assert.equal(cat.search("yingduan")[0]?.name, "英国短毛猫");
  assert.equal(cat.search("Ragdoll")[0]?.name, "布偶猫");
  assert.equal(cat.search("矮脚猫")[0]?.name, "曼基康猫");
  assert.equal(cat.search("奶牛")[0]?.hint, "花色");
  for (const [name, expected] of [["金渐", "金渐层"], ["英短银渐", "银渐层"], ["yinjian", "银渐层"]]) {
    assert.equal(cat.search(name)[0]?.name, expected);
  }
  assert.equal(dog.search("比格巴哥犬")[0]?.name, "巴哥比格犬");
  assert.equal(dog.search("马尔泰")[0]?.hint, "混血");
  assert.equal(cat.search("串串")[0]?.name, "混血猫");
  assert.equal(dog.search("串串")[0]?.name, "混血犬");
  assert.deepEqual(cat.search("边牧"), []);
  assert.deepEqual(dog.search("布偶猫"), []);
});

test("旧档案可按原物种显示插画和推荐模板，歧义或自填文字不会变成任意图片地址", () => {
  assert.equal(profileBreed("边牧", null)?.image, "/breeds/d297.webp");
  assert.equal(profileBreed("英短", null)?.image, "/breeds/c15.webp");
  assert.deepEqual(recommendations("英短"), recommendations("猫"));
  assert.deepEqual(recommendations("边牧"), recommendations("犬"));
  assert.equal(legacyBreed("米克斯"), undefined);
  assert.equal(profileBreed("猫", "../../images/foo"), undefined);
  assert.equal(profileBreed("犬", "布偶猫"), undefined);
});

test("品种是非必填家庭字段。拒绝跨物种错配、环境和超长或多行的品种", () => {
  function parse(breed: string, species = "犬", unit_type = "individual") {
    const data = new FormData();
    for (const [key, value] of Object.entries({ unit_type, species, name: "年糕", breed, current_habitat_id: "" })) {
      data.set(key, value);
    }
    return parseProfile(data);
  }
  const dog = parse(" 柯基 ");
  assert.equal(dog.breed, "柯基犬");
  assert.equal(dog.species, "犬");
  assert.ok(!JSON.stringify(dog.public_bio).includes("柯基"));
  assert.equal(parse("").breed, null);
  assert.equal(parse("小岛上的串串", "猫", "group").breed, "小岛上的串串");
  assert.equal(parse("本地", "鸟类").breed, "本地");
  assert.equal(parse("荷兰猪", "小宠").breed, "豚鼠");
  assert.equal(parse("七彩", "水族", "group").breed, "七彩神仙鱼");
  assert.equal(parse("自填种类", "自填物种").breed, "自填种类");
  for (const bad of [["布偶猫"], ["柴犬", "猫"], ["虎皮鹦鹉", "水族"], ["荷兰猪", "兔子"], ["柯基犬", "犬", "habitat"],
    ["毛".repeat(41)], ["小\n狗"]]) {
    assert.throws(() => parse(bad[0], bad[1], bad[2]), InputError);
  }
});

test("新伙伴按种类、别名、拼音和英文查找，旧档案匹配同一张插画", () => {
  const examples = [
    ["兔子", "荷兰垂耳兔", "荷垂", "hlcet"],
    ["小宠", "金丝熊", "黄金仓鼠", "jin sixiong"],
    ["小宠", "豚鼠", "荷兰猪", "guinea pig"],
    ["鸟类", "虎皮鹦鹉", "虎皮", "hpyw"],
    ["水族", "樱花虾", "樱桃虾", "yinghuaxia"],
    ["爬宠", "豹纹守宫", "豹纹壁虎", "leopard gecko"],
    ["两栖", "墨西哥钝口螈", "六角恐龙", "liujiaokonglong"],
    ["虫宠", "独角仙", "双叉犀金龟", "djx"],
    ["其他", "迷你猪", "小香猪", "mini pig"],
  ] as const;
  const catalog = breedIndex(null);
  assert.equal(catalog.search("龙猫")[0]?.species, "小宠");
  assert.equal(catalog.search("六角恐龙鱼")[0]?.species, "两栖");
  assert.equal(catalog.search("独角仙")[0]?.id, "in1");
  for (const [species, name, alias, query] of examples) {
    const item = findBreed(species, name);
    assert.ok(item);
    assert.equal(legacyBreed(alias), item);
    assert.equal(catalog.search(alias)[0], item);
    assert.equal(breedIndex(species).search(query)[0], item);
  }
  assert.equal(legacyBreed("龙猫")?.species, "小宠");
  assert.equal(legacyBreed("六角恐龙鱼")?.species, "两栖");
  assert.equal(recommendations("水族", "樱花虾")[1].field_type, "text");
  assert.equal(recommendations("两栖", "六角恐龙")[0].title, "水温");
  assert.equal(recommendations("水族", "陆寄居蟹")[0].title, "温度检查");
  assert.ok(recommendations("鸟类", null, "habitat").every((task) => task.title !== "喂食"));
});
