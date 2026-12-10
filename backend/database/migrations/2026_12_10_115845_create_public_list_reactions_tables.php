<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // D-203：いいね・コピーした人は公開内容ごとに1人1行。公開内容を削除すると一緒に消え、
        // 退会した人の行は数を残すため利用者だけを外す（誰がしたかは返さない）。
        foreach (['public_list_likes', 'public_list_copies'] as $name) {
            Schema::create($name, function (Blueprint $table) {
                $table->id();
                $table->foreignId('public_list_id')->constrained()->cascadeOnDelete();
                $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
                $table->timestamp('created_at');
                $table->unique(['public_list_id', 'user_id']);
            });
        }

        // D-203：今あるコピー（D-117・D-196 の数え方）を引き継ぐ。本人のコピーは数えない。
        DB::statement(<<<'SQL'
            INSERT INTO public_list_copies (public_list_id, user_id, created_at)
            SELECT copies.source_public_list_id, copies.user_id, MIN(copies.created_at)
            FROM packing_lists AS copies
            JOIN public_lists ON public_lists.id = copies.source_public_list_id
            WHERE public_lists.user_id IS NULL OR copies.user_id <> public_lists.user_id
            GROUP BY copies.source_public_list_id, copies.user_id
            SQL);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('public_list_copies');
        Schema::dropIfExists('public_list_likes');
    }
};
