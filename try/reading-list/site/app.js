const KEY = "reading-list.v1";
const $ = (selector) => document.querySelector(selector);
const dialog = $("dialog");
const form = $("dialog form");

const load = () => JSON.parse(localStorage.getItem(KEY) ?? "[]");
const store = (books) => localStorage.setItem(KEY, JSON.stringify(books));

function draw() {
  const books = load();
  $("#count").textContent = books.length === 1 ? "1 book" : `${books.length} books`;
  $("#books").replaceChildren(
    ...books.map((book) => {
      const item = document.createElement("li");
      const title = document.createElement("strong");
      title.textContent = book.title;
      const remove = document.createElement("button");
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${book.title}`);
      remove.addEventListener("click", () => {
        store(load().filter((entry) => entry.id !== book.id));
        draw();
      });
      item.append(title, ` ${book.author ? `by ${book.author}` : ""} · ${book.status} `, remove);
      return item;
    }),
  );
}
$("#open").addEventListener("click", () => {
  form.reset();
  $(".problem").textContent = "";
  dialog.showModal();
});
$("#cancel").addEventListener("click", () => dialog.close());
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const { title, author, status } = Object.fromEntries(new FormData(form));
  const books = load();
  if (!title.trim()) return ($(".problem").textContent = "A book needs a title.");
  if (books.some((book) => book.title.toLowerCase() === title.trim().toLowerCase()))
    return ($(".problem").textContent = "This book is already on your list.");
  store([...books, { id: crypto.randomUUID(), title: title.trim(), author: author.trim(), status }]);
  dialog.close();
  draw();
});
draw();
