<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * D-143：名前の上限を50文字から100文字にする。リスト名・持ち物名・グループ名・よく使う項目と
     * よく使うグループの名前・まとめ表示の名前と、公開の写し（D-136）の同じ列。
     * よく使う項目・よく使うグループは、同じ名前の判定のため照合順序 utf8mb4_bin のまま広げる（D-66・D-102）。
     *
     * @var array<string, array{string, string|null}>
     */
    private const COLUMNS = [
        'packing_lists' => ['title', null],
        'packing_list_items' => ['name', null],
        'packing_list_groups' => ['name', null],
        'saved_items' => ['name', 'utf8mb4_bin'],
        'saved_groups' => ['name', 'utf8mb4_bin'],
        'combined_views' => ['name', null],
        'public_lists' => ['title', null],
        'public_list_groups' => ['name', null],
        'public_list_items' => ['name', null],
    ];

    /**
     * Run the migrations.
     */
    public function up(): void
    {
        $this->resize(100);
    }

    /**
     * Reverse the migrations.
     * 50文字を超える名前があると、MySQL が切り捨てずに止めるので、そのときは戻せない。
     */
    public function down(): void
    {
        $this->resize(50);
    }

    private function resize(int $length): void
    {
        foreach (self::COLUMNS as $table => [$column, $collation]) {
            Schema::table($table, function (Blueprint $blueprint) use ($column, $collation, $length) {
                $definition = $blueprint->string($column, $length);
                if ($collation !== null) {
                    $definition->collation($collation);
                }
                $definition->change();
            });
        }
    }
};
