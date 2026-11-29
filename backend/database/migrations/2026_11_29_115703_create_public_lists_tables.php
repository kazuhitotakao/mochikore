<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * D-136：公開は、公開した時点の内容を写した雛形にする。公開用の写しを別の表に持ち、
 * 公開中かは packing_lists.is_public ではなく、写しがあるかで決める。
 */
return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // 元のリスト1件に写しは1件まで。主キーを元のリストの番号にし、URL・通報・運営の非公開・
        // よくコピーされている順（D-117）を今までどおり元のリストの番号で扱う（user_avatars と同じ作り）
        Schema::create('public_lists', function (Blueprint $table) {
            $table->foreignId('packing_list_id')->primary()->constrained()->cascadeOnDelete();
            $table->string('title', 50);
            $table->text('description')->nullable();
            $table->foreignId('category_id')->constrained()->restrictOnDelete();
            // D-23：公開リスト一覧の新しい順は、最初に公開した日時。公開内容を更新しても変えない
            $table->timestamp('published_at');
            // 公開内容を保存した日時（「11/29の内容」）。公開・更新のたびに変える
            $table->timestamp('content_updated_at');
            $table->index(['published_at', 'packing_list_id']);
        });

        Schema::create('public_list_groups', function (Blueprint $table) {
            $table->id();
            $table->foreignId('packing_list_id')->constrained('public_lists', 'packing_list_id')->cascadeOnDelete();
            $table->string('name', 50);
            $table->unsignedInteger('sort_order');
            // D-122：チェックの動きは「繰り返し利用」の印とコピーのために写す
            $table->string('check_mode', 20)->default('normal');
            $table->index(['packing_list_id', 'sort_order']);
        });

        Schema::create('public_list_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('packing_list_id')->constrained('public_lists', 'packing_list_id')->cascadeOnDelete();
            // NULLは未分類（D-56）。グループは写しと一緒にしか消えない
            $table->foreignId('group_id')->nullable()->constrained('public_list_groups')->cascadeOnDelete();
            $table->string('name', 50);
            $table->integer('sort_order');
            $table->index(['packing_list_id', 'sort_order']);
        });

        // D-136：今公開中のリストは、移行のときの内容を写す。一覧の並びを変えないよう、
        // 最初に公開した日時はリストの作成日時にする。運営が非公開にしたリストは公開中ではない（D-48）
        $now = now();
        $lists = DB::table('packing_lists')->where('is_public', true)->whereNull('moderated_at')->orderBy('id')->get();
        foreach ($lists as $list) {
            DB::table('public_lists')->insert([
                'packing_list_id' => $list->id,
                'title' => $list->title,
                'description' => $list->description,
                'category_id' => $list->category_id,
                'published_at' => $list->created_at,
                'content_updated_at' => $now,
            ]);

            $groupIds = [];
            foreach (DB::table('packing_list_groups')->where('packing_list_id', $list->id)->orderBy('sort_order')->orderBy('id')->get() as $group) {
                $groupIds[$group->id] = DB::table('public_list_groups')->insertGetId([
                    'packing_list_id' => $list->id,
                    'name' => $group->name,
                    'sort_order' => $group->sort_order,
                    'check_mode' => $group->check_mode,
                ]);
            }

            $items = DB::table('packing_list_items')->where('packing_list_id', $list->id)->whereNull('deleted_at')
                ->orderBy('sort_order')->orderBy('id')->get();
            foreach ($items->chunk(500) as $chunk) {
                DB::table('public_list_items')->insert($chunk->map(fn (object $item) => [
                    'packing_list_id' => $list->id,
                    'group_id' => $item->group_id === null ? null : $groupIds[$item->group_id],
                    'name' => $item->name,
                    'sort_order' => $item->sort_order,
                ])->values()->all());
            }
        }

        Schema::table('packing_lists', function (Blueprint $table) {
            $table->dropColumn('is_public');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('packing_lists', function (Blueprint $table) {
            $table->boolean('is_public')->default(false)->after('description');
        });

        // 写しがあるリストを公開中に戻す。写しの中身は元のリストへは戻さない（元のリストの今の内容が公開される）
        DB::table('packing_lists')
            ->whereIn('id', DB::table('public_lists')->select('packing_list_id'))
            ->update(['is_public' => true]);

        Schema::dropIfExists('public_list_items');
        Schema::dropIfExists('public_list_groups');
        Schema::dropIfExists('public_lists');
    }
};
