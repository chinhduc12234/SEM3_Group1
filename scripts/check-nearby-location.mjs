import assert from "node:assert/strict";
import { test } from "node:test";
import { findProvinceByName, provinceFromPosition } from "../frontend/src/features/campaigns/nearbyLocation.ts";

const provinces = [
  { code: 14, name: "Tỉnh Sơn La" },
  { code: 1, name: "Thành phố Hà Nội" },
  { code: 79, name: "Thành phố Hồ Chí Minh" },
  { code: 48, name: "Thành phố Đà Nẵng" },
  { code: 46, name: "Thành phố Huế" },
];

test("matches a reverse-geocoded state or city to the official province choices", () => {
  assert.equal(findProvinceByName(provinces, "Son La Province")?.code, 14);
  assert.equal(findProvinceByName(provinces, "Thành phố Hà Nội")?.code, 1);
  assert.equal(findProvinceByName(provinces, "Hanoi")?.code, 1);
  assert.equal(findProvinceByName(provinces, "Ho Chi Minh City")?.code, 79);
  assert.equal(findProvinceByName(provinces, "Tỉnh Bình Dương")?.code, 79);
  assert.equal(findProvinceByName(provinces, "Đà Nẵng")?.code, 48);
  assert.equal(findProvinceByName(provinces, "Thừa Thiên Huế")?.code, 46);
  assert.equal(findProvinceByName(provinces, "Tô Hiệu"), undefined);
});

test("GPS sends only rounded coordinates and returns a province", async () => {
  const location = {
    getCurrentPosition(resolve) { resolve({ coords: { latitude: 21.3271, longitude: 103.91274 } }); }
  };
  const service = async (url, request) => {
    assert.equal(url, "/geocode-location/reverse");
    assert.equal(request.method, "POST");
    assert.equal(request.credentials, "omit");
    assert.deepEqual(JSON.parse(request.body), { latitude: 21.33, longitude: 103.91 });
    return Response.json({ province: "Sơn La" });
  };
  const result = await provinceFromPosition(provinces, location, new AbortController().signal, service);
  assert.equal(result.code, 14);
});

test("a denied location never reaches the API", async () => {
  const location = { getCurrentPosition(_resolve, reject) { reject({ code: 1 }); } };
  await assert.rejects(provinceFromPosition(provinces, location, new AbortController().signal,
    () => assert.fail("A denied request must not call the reverse geocoder")), { code: 1 });
});
