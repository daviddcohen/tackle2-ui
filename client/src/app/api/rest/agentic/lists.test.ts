import { joinedList, resetSharedLists, sharedList } from "./lists";

const deferred = <T>() => {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

afterEach(resetSharedLists);

describe("sharedList", () => {
  it("joins concurrent reads of the same list into one request", async () => {
    const answer = deferred<string[]>();
    const load = jest.fn(() => answer.promise);
    const first = sharedList("/skills", load);
    const second = sharedList("/skills", load);
    answer.resolve(["a"]);
    await expect(first).resolves.toEqual(["a"]);
    await expect(second).resolves.toEqual(["a"]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("asks again once the read settled, and keys reads apart", async () => {
    const load = jest.fn(() => Promise.resolve(["a"]));
    await sharedList("/skills", load);
    await sharedList("/skills", load);
    await sharedList("/agents", load);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("passes a failure to every joined read and then forgets it", async () => {
    const failing = jest.fn(() => Promise.reject(new Error("down")));
    await expect(sharedList("/skills", failing)).rejects.toThrow("down");
    const ok = jest.fn(() => Promise.resolve(["b"]));
    await expect(sharedList("/skills", ok)).resolves.toEqual(["b"]);
  });

  it("forgets held reads on reset", async () => {
    const held = jest.fn(() => new Promise<string[]>(() => {}));
    void sharedList("/skills", held);
    resetSharedLists();
    const ok = jest.fn(() => Promise.resolve(["c"]));
    await expect(sharedList("/skills", ok)).resolves.toEqual(["c"]);
  });
});

describe("joinedList", () => {
  it("answers undefined when the referenced list cannot be read", async () => {
    await expect(
      joinedList(() => Promise.reject(new Error("forbidden")))
    ).resolves.toBeUndefined();
  });
});
