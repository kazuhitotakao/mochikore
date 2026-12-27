<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * D-286：「くり返し使うリスト」の設定。チェックの履歴から「いつもの」・そろそろ必要な項目を出すかを、リストごとに持つ。
 * NULL はカテゴリーの初期設定（買い物だけオン）に従う。true・false は利用者が選んだ値で、カテゴリーを変えても保つ。
 * 既定値を NULL にして、今あるリストの行は書き換えない（買い物はオン、ほかはオフのまま動く）。
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('packing_lists', function (Blueprint $table) {
            $table->boolean('is_recurring')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('packing_lists', function (Blueprint $table) {
            $table->dropColumn('is_recurring');
        });
    }
};
