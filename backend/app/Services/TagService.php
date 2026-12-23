<?php

namespace App\Services;

use App\Models\PublicList;
use App\Models\Tag;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * D-82：公開リストのタグ。付ける・おすすめ・入力の候補・整理をまとめる。
 * 使われた数は持たず、見られる公開リスト（PublicList::listed）から読むたびに数える（D-207 と同じ）。
 */
class TagService
{
    /**
     * 公開リストのタグを、選んだ順に置き換える。呼ぶ側のトランザクションの中で使い、公開リストは先にロックしておく。
     *
     * @param  list<string>  $names
     */
    public function sync(PublicList $publicList, array $names): void
    {
        $order = $this->resolve($names)->values()
            ->mapWithKeys(fn (Tag $tag, int $index) => [$tag->id => ['sort_order' => $index]]);

        $publicList->tags()->sync($order->all());
    }

    /**
     * 「タグを選択」の画面のおすすめ（API-94）。カテゴリー関連は20件まで。まだ使われていない初期タグも出し、共通の初期タグは共通タグにだけ出す。
     * 共通タグは人気とそのカテゴリー用の共通タグ（TagSeeder の PREFERRED_COMMON）だけにし、共通タグ全体の順では埋めない
     * （利用者が案から選んだ。埋めると、どのカテゴリーでも人・年齢のタグが並ぶため。ほかの共通タグは入力して探す）。
     * 共通タグは件数で切らない（利用者の指示。種類ごとに並べた表を最後まで見せる。共通タグは初期タグだけなので多くても45個）。
     *
     * @return array{category: list<string>, common: list<string>}
     */
    public function suggestionsForPublishing(int $categoryId): array
    {
        $category = $this->popular($categoryId, common: false, limit: Tag::PICKER_SUGGESTIONS)
            ->merge($this->categoryInitial($categoryId, common: false)->pluck('tags.name'));

        $common = $this->popular($categoryId, common: true, limit: null)
            ->merge($this->categoryInitial($categoryId, common: true)->pluck('tags.name'));

        return [
            'category' => $category->unique()->take(Tag::PICKER_SUGGESTIONS)->values()->all(),
            'common' => $common->unique()->values()->all(),
        ];
    }

    /**
     * 公開リスト一覧（SC-10）のおすすめ（API-15 の meta）。使われているタグだけを合わせて8件まで。
     * カテゴリーを選んでいれば、そのカテゴリーの公開リストで数える。利用者が作ったタグは人気タグになるまで出さない。
     *
     * @return list<string>
     */
    public function suggestionsForSearch(?int $categoryId): array
    {
        $names = $this->popular($categoryId);

        if ($categoryId === null) {
            // 全体では、人気タグの後に使っている人の多い初期タグ
            $names = $names->merge(Tag::query()
                ->joinSub($this->usage(null), 'tag_usage', 'tag_usage.tag_id', '=', 'tags.id')
                ->where('tags.is_initial', true)
                ->orderByDesc('tag_usage.users_count')->orderBy('tags.id')
                ->limit(Tag::SUGGESTIONS)->pluck('tags.name'));
        } else {
            $usage = $this->usage($categoryId);
            $names = $names
                ->merge($this->categoryInitial($categoryId, common: false)->joinSub($usage, 'tag_usage', 'tag_usage.tag_id', '=', 'tags.id')->pluck('tags.name'))
                ->merge($this->categoryInitial($categoryId, common: true)->joinSub($usage, 'tag_usage', 'tag_usage.tag_id', '=', 'tags.id')->pluck('tags.name'))
                ->merge(Tag::query()->joinSub($usage, 'tag_usage', 'tag_usage.tag_id', '=', 'tags.id')
                    ->whereNotNull('tags.common_sort_order')->orderBy('tags.common_sort_order')->pluck('tags.name'));
        }

        return $names->unique()->take(Tag::SUGGESTIONS)->values()->all();
    }

    /**
     * 入力したときの候補（API-95）。カテゴリーに関係なく、初期タグと一般公開中のリストで使われているタグから探す。
     * 順は 同じタグ → 入れた文字で始まるタグ → 使っている人の多い順。exact_match は、同じタグが候補にあるか
     * （ないときだけ画面が「＋ 追加」を出す。候補に出ないタグと同じでも、付けるときにそのタグを使う）。
     *
     * @return array{tags: list<string>, exact_match: bool}
     */
    public function search(string $keyword): array
    {
        $key = Tag::normalize($keyword);
        $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $key);

        $rows = Tag::query()
            ->leftJoinSub($this->usage(null), 'tag_usage', 'tag_usage.tag_id', '=', 'tags.id')
            ->whereRaw("tags.normalized_name LIKE ? ESCAPE '!'", ['%'.$escaped.'%'])
            ->where(fn (Builder $query) => $query->where('tags.is_initial', true)->orWhereNotNull('tag_usage.tag_id'))
            ->orderByRaw('tags.normalized_name = ? DESC', [$key])
            ->orderByRaw("tags.normalized_name LIKE ? ESCAPE '!' DESC", [$escaped.'%'])
            ->orderByRaw('COALESCE(tag_usage.users_count, 0) DESC')
            ->orderBy('tags.id')
            ->limit(Tag::CANDIDATES)
            ->get(['tags.name', 'tags.normalized_name']);

        return [
            'tags' => $rows->pluck('name')->all(),
            'exact_match' => $rows->contains(fn (Tag $tag) => $tag->normalized_name === $key),
        ];
    }

    /**
     * 運営がタグを消す（管理コマンド）。付いていた公開リストからも外れる。初期タグは TagSeeder で入れ直されるので消さない。
     *
     * @return array{tag: Tag|null, deleted: bool, lists: int} tag は見つからなければ null。初期タグは deleted が false
     */
    public function delete(string $name): array
    {
        return DB::transaction(function () use ($name) {
            $tag = Tag::query()->where('normalized_name', Tag::normalize($name))->lockForUpdate()->first();
            if ($tag === null || $tag->is_initial) {
                return ['tag' => $tag, 'deleted' => false, 'lists' => 0];
            }

            $lists = DB::table('public_list_tags')->where('tag_id', $tag->id)->count();
            $tag->delete();

            return ['tag' => $tag, 'deleted' => true, 'lists' => $lists];
        }, 3);
    }

    /**
     * 毎日の整理：だれも使わなくなった利用者のタグ（付いた公開リストが0件）を消す。初期タグは使われていなくても残す。
     * 付けている途中のタグは共有ロックされるので、ロックを取ってから確かめ直す。
     */
    public function deleteUnused(): int
    {
        $deleted = 0;
        Tag::query()->where('is_initial', false)->whereDoesntHave('publicLists')
            ->select('id')->chunkById(100, function ($tags) use (&$deleted) {
                foreach ($tags as $tag) {
                    $deleted += DB::transaction(function () use ($tag) {
                        $locked = Tag::query()->whereKey($tag->id)->where('is_initial', false)->lockForUpdate()->first();
                        if ($locked === null || DB::table('public_list_tags')->where('tag_id', $locked->id)->sharedLock()->exists()) {
                            return 0;
                        }
                        $locked->delete();

                        return 1;
                    }, 3);
                }
            });

        return $deleted;
    }

    /**
     * 選んだ名前を、登録済みのタグか新しいタグにする。同じタグは最初の1つにまとめる（選んだ順を保つ）。
     * 重なりは、候補に出る・出ないに関係なく登録されているすべてのタグで確かめる。同時に作られたら、できている方を使う。
     *
     * @param  list<string>  $names
     * @return Collection<int, Tag>
     */
    private function resolve(array $names): Collection
    {
        /** @var list<array{key: string, name: string}> $wanted */
        $wanted = [];
        $seen = [];
        foreach ($names as $name) {
            $key = Tag::normalize($name);
            if (! isset($seen[$key])) {
                $seen[$key] = true;
                $wanted[] = ['key' => $key, 'name' => $name];
            }
        }
        if ($wanted === []) {
            return collect();
        }

        // 毎日の整理・運営の削除が、付ける途中のタグを消さないよう共有ロックで読む
        $existing = Tag::query()->whereIn('normalized_name', array_column($wanted, 'key'))->sharedLock()->get();

        // 数字だけのタグも文字のまま比べる（配列のキーや == では "01" と "1" が同じになる）
        return collect($wanted)->map(fn (array $tag) => $existing->first(fn (Tag $found) => $found->normalized_name === $tag['key'])
            ?? Tag::createOrFirst(['normalized_name' => $tag['key']], ['name' => $tag['name']]));
    }

    /**
     * 人気タグ：見られる公開リストで、使っている人が5人以上のタグを、人数の多い順（同じなら先に登録されたタグ）に。
     * common を指定すると、共通の初期タグだけ・それ以外だけに分ける。limit はおすすめに出す数（null なら切らない）。
     *
     * @return Collection<int, string>
     */
    private function popular(?int $categoryId, ?bool $common = null, ?int $limit = Tag::SUGGESTIONS): Collection
    {
        return Tag::query()
            ->joinSub($this->usage($categoryId)->having('users_count', '>=', Tag::POPULAR_USERS), 'tag_usage', 'tag_usage.tag_id', '=', 'tags.id')
            ->when($common === true, fn (Builder $query) => $query->whereNotNull('tags.common_sort_order'))
            ->when($common === false, fn (Builder $query) => $query->whereNull('tags.common_sort_order'))
            ->orderByDesc('tag_usage.users_count')->orderBy('tags.id')
            ->when($limit !== null, fn (Builder $query) => $query->limit($limit))
            ->pluck('tags.name');
    }

    /**
     * カテゴリーに関連する初期タグ（common: false）か、そのカテゴリーで先に出す共通タグ（common: true）を、決めた順に。
     *
     * @return Builder<Tag>
     */
    private function categoryInitial(int $categoryId, bool $common): Builder
    {
        return Tag::query()
            ->join('category_tags', 'category_tags.tag_id', '=', 'tags.id')
            ->where('category_tags.category_id', $categoryId)
            ->when($common, fn (Builder $query) => $query->whereNotNull('tags.common_sort_order'), fn (Builder $query) => $query->whereNull('tags.common_sort_order'))
            ->orderBy('category_tags.sort_order');
    }

    /**
     * タグごとに、見られる公開リストで使っている人の数。同じ人の何件もの公開リストは1人と数える。
     * 削除・運営が非公開にした公開リストは数えず、退会した人が残した公開リスト（user_id が NULL）は人数に入れない
     * （使われているタグには入る）。
     */
    private function usage(?int $categoryId): QueryBuilder
    {
        $lists = PublicList::listed()
            ->when($categoryId !== null, fn (Builder $query) => $query->where('category_id', $categoryId))
            ->select(['public_lists.id', 'public_lists.user_id']);

        return DB::table('public_list_tags')
            ->joinSub($lists, 'listed_lists', 'listed_lists.id', '=', 'public_list_tags.public_list_id')
            ->groupBy('public_list_tags.tag_id')
            ->select('public_list_tags.tag_id')
            ->selectRaw('COUNT(DISTINCT listed_lists.user_id) AS users_count');
    }
}
